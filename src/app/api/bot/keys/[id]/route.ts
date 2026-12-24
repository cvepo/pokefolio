import { NextResponse } from "next/server"
import { handleBotError, requireAdmin } from "@/lib/bot/http"
import { revokeBotApiKey } from "@/lib/bot/keys"

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(request)
  if (admin !== true) return admin
  try {
    const { id } = await params
    return NextResponse.json({ key: await revokeBotApiKey(id) })
  } catch (error) {
    return handleBotError(error)
  }
}
