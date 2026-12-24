import { supabase } from "@/lib/supabase-server"

export async function writeBotAudit(entry: {
  keyId: string | null
  action: string
  payload: unknown
  result: unknown
}): Promise<void> {
  const { error } = await supabase.from("bot_audit_log").insert({
    key_id: entry.keyId,
    action: entry.action,
    payload: entry.payload ?? null,
    result: entry.result ?? null,
  })
  if (error) {
    console.error("[bot] audit log write failed:", error.message)
  }
}
