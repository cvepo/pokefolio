#!/usr/bin/env node
/**
 * Create, list, or revoke Pokéfolio bot API keys.
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 * The raw token is printed once on create; only the SHA-256 hash is stored.
 *
 *   node scripts/bot-keys.mjs list
 *   node scripts/bot-keys.mjs create --name pokebot --scopes read,write
 *   node scripts/bot-keys.mjs revoke --id <uuid>
 */

import { createHash, randomBytes } from "node:crypto"
import { createClient } from "@supabase/supabase-js"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY")
  process.exit(1)
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const [command, ...rest] = process.argv.slice(2)

function arg(flag) {
  const index = rest.indexOf(flag)
  return index >= 0 ? rest[index + 1] : undefined
}

function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

async function list() {
  const { data, error } = await supabase
    .from("bot_api_keys")
    .select("id, name, scopes, created_at, last_used_at, revoked_at")
    .order("created_at", { ascending: false })
  if (error) throw error
  console.log(JSON.stringify(data, null, 2))
}

async function create() {
  const name = arg("--name") ?? "pokebot"
  const scopes = (arg("--scopes") ?? "read,write")
    .split(",")
    .map((scope) => scope.trim())
    .filter((scope) => scope === "read" || scope === "write")
  if (!scopes.length) throw new Error("scopes must include read and/or write")
  const token = `pkb_${randomBytes(32).toString("base64url")}`
  const { data, error } = await supabase
    .from("bot_api_keys")
    .insert({ name, key_hash: hashToken(token), scopes })
    .select("id, name, scopes, created_at")
    .single()
  if (error) throw error
  console.log(JSON.stringify({ key: data, token, warning: "Store this token now. Only the hash is kept." }, null, 2))
}

async function revoke() {
  const id = arg("--id")
  if (!id) throw new Error("--id is required")
  const { data, error } = await supabase
    .from("bot_api_keys")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null)
    .select("id, name, revoked_at")
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error("API key not found or already revoked")
  console.log(JSON.stringify(data, null, 2))
}

try {
  if (command === "list") await list()
  else if (command === "create") await create()
  else if (command === "revoke") await revoke()
  else {
    console.error("Usage: node scripts/bot-keys.mjs <list|create|revoke> [--name] [--scopes] [--id]")
    process.exit(1)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
