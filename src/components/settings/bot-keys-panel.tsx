"use client"

import { useEffect, useState } from "react"
import { apiFetch } from "@/lib/base-path"
import type { BotApiKey } from "@/lib/supabase"

export function BotKeysPanel() {
  const [keys, setKeys] = useState<BotApiKey[]>([])
  const [name, setName] = useState("pokebot")
  const [token, setToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  async function refresh() {
    const res = await apiFetch("/api/bot/keys")
    const body = await res.json()
    if (!res.ok) throw new Error(body.error ?? "Could not list bot keys")
    setKeys(Array.isArray(body.keys) ? body.keys : [])
  }

  useEffect(() => {
    refresh()
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not list bot keys"))
      .finally(() => setLoading(false))
  }, [])

  async function createKey() {
    setSaving(true)
    setError(null)
    setToken(null)
    try {
      const res = await apiFetch("/api/bot/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, scopes: ["read", "write"] }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? "Could not create key")
      setToken(body.token)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create key")
    } finally {
      setSaving(false)
    }
  }

  async function revoke(id: string) {
    setError(null)
    try {
      const res = await apiFetch(`/api/bot/keys/${id}`, { method: "DELETE" })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? "Could not revoke key")
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke key")
    }
  }

  return (
    <div className="border border-border rounded-lg p-5 bg-card space-y-4">
      <div>
        <h2 className="font-semibold">Bot API keys</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Generate a hashed key for pokebot. The raw token is shown once. Keys can read and write
          portfolio data through <code className="text-xs">/api/bot</code> and{" "}
          <code className="text-xs">/api/mcp</code>; they cannot sync, change settings, or delete
          portfolios.
        </p>
      </div>

      <div className="flex gap-2 flex-wrap">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="flex-1 min-w-[12rem] rounded-md border border-border bg-background px-3 py-2 text-sm"
          placeholder="Key name"
        />
        <button
          onClick={() => void createKey()}
          disabled={saving || !name.trim()}
          className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Creating…" : "Generate key"}
        </button>
      </div>

      {token && (
        <div className="rounded-md bg-amber-500/10 p-3 text-xs space-y-1">
          <p className="font-medium text-amber-600 dark:text-amber-400">
            Copy this token now. It will not be shown again.
          </p>
          <code className="block break-all text-foreground">{token}</code>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading ? (
        <div className="h-10 bg-muted rounded animate-pulse" />
      ) : keys.length === 0 ? (
        <p className="text-sm text-muted-foreground">No bot keys yet.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {keys.map((key) => (
            <li key={key.id} className="py-2 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium">{key.name}</p>
                <p className="text-xs text-muted-foreground">
                  {key.scopes.join(", ")}
                  {key.revoked_at ? " · revoked" : ""}
                  {key.last_used_at ? ` · last used ${key.last_used_at.slice(0, 10)}` : ""}
                </p>
              </div>
              {!key.revoked_at && (
                <button
                  onClick={() => void revoke(key.id)}
                  className="text-xs text-destructive hover:underline"
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
