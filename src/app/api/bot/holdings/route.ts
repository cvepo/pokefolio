import { NextResponse } from "next/server"
import { handleBotError, queryFlag, requireBotActor } from "@/lib/bot/http"
import { listHoldings } from "@/lib/bot/service"

export async function GET(request: Request) {
  const actor = await requireBotActor(request, "read")
  if (actor instanceof NextResponse) return actor
  try {
    const { searchParams } = new URL(request.url)
    const status = searchParams.get("status")
    return NextResponse.json(
      await listHoldings(searchParams.get("portfolio_id"), {
        status: status === "held" || status === "sold" || status === "all" ? status : undefined,
        incoming: queryFlag(searchParams.get("incoming")),
        personal_collection: queryFlag(searchParams.get("personal_collection")),
        listed_for_sale: queryFlag(searchParams.get("listed_for_sale")),
      })
    )
  } catch (error) {
    return handleBotError(error)
  }
}
