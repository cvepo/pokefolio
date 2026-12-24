import { supabase } from "@/lib/supabase-server"
import type { BotApiKeyScope } from "@/lib/supabase"
import { extractBearerToken, hashBotApiKey, hashesEqual } from "./crypto"

export type BotActor = {
  kind: "bot"
  keyId: string
  name: string
  scopes: BotApiKeyScope[]
}

export type AdminActor = {
  kind: "admin"
}

export type AuthFailure = { error: string; status: 401 | 403 }

type KeyRow = {
  id: string
  name: string
  key_hash: string
  scopes: string[]
  revoked_at: string | null
}

function asScopes(scopes: string[]): BotApiKeyScope[] {
  return scopes.filter((scope): scope is BotApiKeyScope => scope === "read" || scope === "write")
}

export function hasAdminCookie(cookieValue: string | undefined): boolean {
  const password = process.env.ADMIN_PASSWORD
  return Boolean(password && cookieValue && cookieValue === password)
}

/**
 * Verify a Bearer bot API key against stored SHA-256 hashes.
 * Updates last_used_at on success. Never accepts ADMIN_PASSWORD or CRON_SECRET.
 */
export async function authenticateBotRequest(
  authorizationHeader: string | null
): Promise<BotActor | AuthFailure> {
  const token = extractBearerToken(authorizationHeader)
  if (!token) return { error: "Unauthorized", status: 401 }

  const computed = hashBotApiKey(token)
  const { data, error } = await supabase
    .from("bot_api_keys")
    .select("id, name, key_hash, scopes, revoked_at")
    .eq("key_hash", computed)
    .maybeSingle()

  if (error || !data) return { error: "Unauthorized", status: 401 }
  const row = data as KeyRow
  if (!hashesEqual(row.key_hash, computed)) return { error: "Unauthorized", status: 401 }
  if (row.revoked_at) return { error: "Unauthorized", status: 401 }

  const scopes = asScopes(row.scopes ?? [])
  if (scopes.length === 0) return { error: "Unauthorized", status: 401 }

  void supabase
    .from("bot_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", row.id)

  return { kind: "bot", keyId: row.id, name: row.name, scopes }
}

export function requireScope(
  actor: BotActor,
  scope: BotApiKeyScope
): AuthFailure | null {
  if (actor.scopes.includes(scope)) return null
  // A write key can also read; a read-only key cannot write.
  if (scope === "read" && actor.scopes.includes("write")) return null
  return { error: "Forbidden", status: 403 }
}

export function isAuthFailure(value: unknown): value is AuthFailure {
  return typeof value === "object" && value !== null && "status" in value && "error" in value
}
