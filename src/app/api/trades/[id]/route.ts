import { NextResponse } from "next/server"
import { supabase } from "@/lib/supabase-server"
import { loadTradeGroups } from "@/lib/transactions/enrich"
import { isCashParseError, parseTradeCash } from "@/lib/transactions/trade-edge"
import { rebuildPortfolioSnapshots } from "@/lib/rebuild-portfolio-snapshots"
import { refreshAnalyticsAfterMutation } from "@/lib/analytics/refresh"
import { isAcquisition, timelineGoesNegative } from "@/lib/holdings"
import type { Transaction } from "@/lib/supabase"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "JSON object body is required" }, { status: 400 })
  }

  const { data: legs, error } = await supabase.from("transactions").select("*").eq("trade_group_id", id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!legs?.length) return NextResponse.json({ error: "Trade not found" }, { status: 404 })

  const existing = (await loadTradeGroups(supabase, [id])).get(id)
  const cash = parseTradeCash({
    cash_in: body.cash_in === undefined ? existing?.cash_in ?? 0 : body.cash_in,
    cash_out: body.cash_out === undefined ? existing?.cash_out ?? 0 : body.cash_out,
  })
  if (isCashParseError(cash)) return NextResponse.json({ error: cash.error }, { status: 400 })

  const first = legs[0] as Transaction
  const { error: upsertError } = await supabase.from("trade_groups").upsert(
    {
      id,
      portfolio_id: first.portfolio_id,
      transaction_date: first.transaction_date,
      cash_in: cash.cash_in,
      cash_out: cash.cash_out,
      notes: existing?.notes ?? first.notes,
    },
    { onConflict: "id" }
  )
  if (upsertError) {
    return NextResponse.json(
      {
        error: `Could not save trade cash. Run supabase/migrations/011_trade_edge.sql, then retry. (${upsertError.message})`,
      },
      { status: 500 }
    )
  }

  return NextResponse.json({ trade_group_id: id, cash_in: cash.cash_in, cash_out: cash.cash_out })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data: legs, error } = await supabase.from("transactions").select("*").eq("trade_group_id", id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!legs?.length) return NextResponse.json({ error: "Trade not found" }, { status: 404 })

  const portfolioId = (legs[0] as Transaction).portfolio_id
  for (const row of legs as Transaction[]) {
    if (!isAcquisition(row.type)) continue
    const { data: siblings } = await supabase
      .from("transactions")
      .select("*")
      .eq("portfolio_id", row.portfolio_id)
      .eq("product_id", row.product_id)
    const remaining = ((siblings ?? []) as Transaction[]).filter((tx) => tx.trade_group_id !== id)
    if (timelineGoesNegative(remaining)) {
      return NextResponse.json(
        { error: "Deleting this trade would cause net holdings to drop below 0." },
        { status: 400 }
      )
    }
  }

  const { error: deleteError } = await supabase.from("transactions").delete().eq("trade_group_id", id)
  if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 })
  await supabase.from("trade_groups").delete().eq("id", id)

  await rebuildPortfolioSnapshots([portfolioId])
  await refreshAnalyticsAfterMutation(portfolioId)
  return NextResponse.json({ ok: true, deleted: legs.length })
}
