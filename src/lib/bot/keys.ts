import { supabase } from "@/lib/supabase-server"
import type { BotApiKey, BotApiKeyScope } from "@/lib/supabase"
import { generateBotApiKey } from "./crypto"

const PUBLIC_COLUMNS = "id, name, scopes, created_at, last_used_at, revoked_at"

function normalizeScopes(raw: unknown): BotApiKeyScope[] | { error: string } {
  const values = Array.isArray(raw) ? raw : ["read", "write"]
  const scopes = [...new Set(values.map(String))].filter(
    (scope): scope is BotApiKeyScope => scope === "read" || scope === "write"
  )
  if (scopes.length === 0) return { error: "scopes must include 'read' and/or 'write'" }
  return scopes
}

export async function listBotApiKeys(): Promise<BotApiKey[]> {
  const { data, error } = await supabase
    .from("bot_api_keys")
    .select(PUBLIC_COLUMNS)
    .order("created_at", { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as BotApiKey[]
}

export async function createBotApiKey(input: {
  name: string
  scopes?: unknown
}): Promise<{ key: BotApiKey; token: string }> {
  const name = input.name.trim()
  if (!name) throw new Error("name is required")
  const scopes = normalizeScopes(input.scopes)
  if ("error" in scopes) throw new Error(scopes.error)

  const minted = generateBotApiKey()
  const { data, error } = await supabase
    .from("bot_api_keys")
    .insert({ name, key_hash: minted.hash, scopes })
    .select(PUBLIC_COLUMNS)
    .single()
  if (error || !data) throw new Error(error?.message ?? "Could not create API key")
  return { key: data as BotApiKey, token: minted.token }
}

export async function revokeBotApiKey(id: string): Promise<BotApiKey> {
  const { data, error } = await supabase
    .from("bot_api_keys")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null)
    .select(PUBLIC_COLUMNS)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error("API key not found or already revoked")
  return data as BotApiKey
}
