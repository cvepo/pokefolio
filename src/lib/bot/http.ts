import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import {
  authenticateBotRequest,
  hasAdminCookie,
  isAuthFailure,
  requireScope,
  type BotActor,
} from "./auth"
import { BotServiceError } from "./service"
import type { BotApiKeyScope } from "@/lib/supabase"

export function jsonError(error: string, status: number, details?: unknown) {
  return NextResponse.json(details === undefined ? { error } : { error, details }, { status })
}

export async function requireBotActor(
  request: Request,
  scope: BotApiKeyScope
): Promise<BotActor | NextResponse> {
  const actor = await authenticateBotRequest(request.headers.get("authorization"))
  if (isAuthFailure(actor)) return jsonError(actor.error, actor.status)
  const denied = requireScope(actor, scope)
  if (denied) return jsonError(denied.error, denied.status)
  return actor
}

export async function requireAdmin(_request?: Request): Promise<true | NextResponse> {
  const cookieStore = await cookies()
  if (!hasAdminCookie(cookieStore.get("auth")?.value)) {
    return jsonError("Unauthorized", 401)
  }
  return true
}

export function handleBotError(error: unknown) {
  if (error instanceof BotServiceError) {
    return jsonError(error.message, error.status, error.details)
  }
  const message = error instanceof Error ? error.message : "Unexpected error"
  return jsonError(message, 500)
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BotServiceError("JSON object body is required")
  }
  return body as Record<string, unknown>
}

export function queryFlag(value: string | null): boolean | undefined {
  if (value == null || value === "") return undefined
  if (value === "true" || value === "1") return true
  if (value === "false" || value === "0") return false
  return undefined
}
