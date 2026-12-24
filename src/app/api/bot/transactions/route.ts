import { NextResponse } from "next/server"
import { handleBotError, readJson, requireBotActor } from "@/lib/bot/http"
import { listTransactions, logTransaction } from "@/lib/bot/service"

export async function GET(request: Request) {
  const actor = await requireBotActor(request, "read")
  if (actor instanceof NextResponse) return actor
  try {
    const { searchParams } = new URL(request.url)
    return NextResponse.json(
      await listTransactions({
        portfolio_id: searchParams.get("portfolio_id"),
        product_id: searchParams.get("product_id"),
        query: searchParams.get("query"),
        live: searchParams.get("live") === "true",
      })
    )
  } catch (error) {
    return handleBotError(error)
  }
}

export async function POST(request: Request) {
  const actor = await requireBotActor(request, "write")
  if (actor instanceof NextResponse) return actor
  try {
    const body = await readJson(request)
    const result = await logTransaction({ keyId: actor.keyId }, body)
    const status = "idempotent_replay" in result && result.idempotent_replay ? 200 : body.dry_run ? 200 : 201
    return NextResponse.json(result, { status })
  } catch (error) {
    return handleBotError(error)
  }
}
