import { NextResponse } from "next/server"
import { handleBotError, requireBotActor } from "@/lib/bot/http"
import { getPortfolio } from "@/lib/bot/service"

export async function GET(request: Request) {
  const actor = await requireBotActor(request, "read")
  if (actor instanceof NextResponse) return actor
  try {
    const { searchParams } = new URL(request.url)
    return NextResponse.json(await getPortfolio(searchParams.get("portfolio_id")))
  } catch (error) {
    return handleBotError(error)
  }
}
