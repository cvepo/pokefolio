import { NextResponse } from "next/server"
import { handleBotError, requireBotActor } from "@/lib/bot/http"
import { searchProducts } from "@/lib/bot/service"

export async function GET(request: Request) {
  const actor = await requireBotActor(request, "read")
  if (actor instanceof NextResponse) return actor
  try {
    const { searchParams } = new URL(request.url)
    const query = searchParams.get("q") ?? searchParams.get("query") ?? ""
    return NextResponse.json(
      await searchProducts({ query, live: searchParams.get("live") === "true" })
    )
  } catch (error) {
    return handleBotError(error)
  }
}
