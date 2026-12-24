import { NextResponse } from "next/server"
import { handleBotError, readJson, requireAdmin } from "@/lib/bot/http"
import { createBotApiKey, listBotApiKeys } from "@/lib/bot/keys"

export async function GET(request: Request) {
  const admin = await requireAdmin(request)
  if (admin !== true) return admin
  try {
    return NextResponse.json({ keys: await listBotApiKeys() })
  } catch (error) {
    return handleBotError(error)
  }
}

export async function POST(request: Request) {
  const admin = await requireAdmin(request)
  if (admin !== true) return admin
  try {
    const body = await readJson(request)
    const created = await createBotApiKey({
      name: typeof body.name === "string" ? body.name : "",
      scopes: body.scopes,
    })
    return NextResponse.json(
      {
        key: created.key,
        token: created.token,
        warning: "Store this token now. Pokéfolio only keeps a SHA-256 hash.",
      },
      { status: 201 }
    )
  } catch (error) {
    return handleBotError(error)
  }
}
