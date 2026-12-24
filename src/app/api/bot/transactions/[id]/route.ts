import { NextResponse } from "next/server"
import { handleBotError, readJson, requireBotActor } from "@/lib/bot/http"
import { deleteBotTransaction, updateTransaction } from "@/lib/bot/service"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireBotActor(request, "write")
  if (actor instanceof NextResponse) return actor
  try {
    const { id } = await params
    const body = await readJson(request)
    return NextResponse.json(await updateTransaction({ keyId: actor.keyId }, id, body))
  } catch (error) {
    return handleBotError(error)
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireBotActor(request, "write")
  if (actor instanceof NextResponse) return actor
  try {
    const { id } = await params
    const { searchParams } = new URL(request.url)
    return NextResponse.json(
      await deleteBotTransaction({ keyId: actor.keyId }, id, searchParams.get("dry_run") === "true")
    )
  } catch (error) {
    return handleBotError(error)
  }
}
