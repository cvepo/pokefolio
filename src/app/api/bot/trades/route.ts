import { NextResponse } from "next/server"
import { handleBotError, readJson, requireBotActor } from "@/lib/bot/http"
import { logTrade } from "@/lib/bot/service"

export async function POST(request: Request) {
  const actor = await requireBotActor(request, "write")
  if (actor instanceof NextResponse) return actor
  try {
    const body = await readJson(request)
    const result = await logTrade({ keyId: actor.keyId }, body)
    const status = "idempotent_replay" in result && result.idempotent_replay ? 200 : body.dry_run ? 200 : 201
    return NextResponse.json(result, { status })
  } catch (error) {
    return handleBotError(error)
  }
}
