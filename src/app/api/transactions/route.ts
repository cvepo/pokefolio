import { NextResponse } from "next/server"
import { supabase } from "@/lib/supabase-server"
import { asJoinedRecord, type LedgerTransaction } from "@/lib/transactions/ledger"
import { enrichLedgerTrades } from "@/lib/transactions/enrich"
import type { Portfolio, Product } from "@/lib/supabase"

const PAGE = 1000

/**
 * GET /api/transactions?portfolioId=
 *
 * Full ledger for the Transactions tab. Omit portfolioId to include every
 * portfolio. Pages past Supabase's 1,000-row default cap.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const portfolioId = searchParams.get("portfolioId")

  const rows: LedgerTransaction[] = []
  for (let from = 0; ; from += PAGE) {
    let query = supabase
      .from("transactions")
      .select("*, product:products(*), portfolio:portfolios(id, name)")
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1)

    if (portfolioId) query = query.eq("portfolio_id", portfolioId)

    const { data, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const page = (data ?? []) as Array<
      LedgerTransaction & {
        product?: Product | Product[] | null
        portfolio?: Pick<Portfolio, "id" | "name"> | Array<Pick<Portfolio, "id" | "name">> | null
      }
    >
    for (const row of page) {
      rows.push({
        ...row,
        product: asJoinedRecord(row.product) ?? undefined,
        portfolio: asJoinedRecord(row.portfolio),
      })
    }
    if (page.length < PAGE) break
  }

  return NextResponse.json(await enrichLedgerTrades(supabase, rows))
}
