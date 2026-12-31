import { NextResponse } from "next/server"
import { handleBotError, readJson, requireBotActor } from "@/lib/bot/http"
import { listTrades, updateTradeCash } from "@/lib/bot/service"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireBotActor(request, "read")
  if (actor instanceof NextResponse) return actor
  try {
    const { id } = await params
    const { searchParams } = new URL(request.url)
    const result = await listTrades({
      portfolio_id: searchParams.get("portfolio_id"),
      trade_group_id: id,
    })
    return NextResponse.json(result.trades[0] ?? { error: "Trade not found" }, {
      status: result.trades[0] ? 200 : 404,
    })
  } catch (error) {
    return handleBotError(error)
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireBotActor(request, "write")
  if (actor instanceof NextResponse) return actor
  try {
    const { id } = await params
    const body = await readJson(request)
    return NextResponse.json(await updateTradeCash({ keyId: actor.keyId }, id, body))
  } catch (error) {
    return handleBotError(error)
  }
}
