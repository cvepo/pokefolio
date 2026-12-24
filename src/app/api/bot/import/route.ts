import { NextResponse } from "next/server"
import { handleBotError, readJson, requireBotActor } from "@/lib/bot/http"
import { importRows } from "@/lib/bot/service"

export async function POST(request: Request) {
  const actor = await requireBotActor(request, "write")
  if (actor instanceof NextResponse) return actor
  try {
    const body = await readJson(request)
    return NextResponse.json(await importRows({ keyId: actor.keyId }, body))
  } catch (error) {
    return handleBotError(error)
  }
}
