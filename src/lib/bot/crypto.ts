import { createHash, randomBytes, timingSafeEqual } from "node:crypto"

const KEY_PREFIX = "pkb_"

/** SHA-256 hex digest of a bot API token. Only the hash is stored. */
export function hashBotApiKey(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

/**
 * Constant-time comparison of two SHA-256 hex digests.
 * Returns false when either value is missing or the lengths differ.
 */
export function hashesEqual(left: string, right: string): boolean {
  try {
    const a = Buffer.from(left, "hex")
    const b = Buffer.from(right, "hex")
    if (a.length === 0 || a.length !== b.length) return false
    return timingSafeEqual(a, b)
  } catch {
    return false
  }
}

/** Mint a new raw token. The caller stores only `hashBotApiKey(token)`. */
export function generateBotApiKey(): { token: string; hash: string; prefix: string } {
  const token = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`
  return { token, hash: hashBotApiKey(token), prefix: token.slice(0, 8) }
}

export function extractBearerToken(header: string | null): string | null {
  if (!header) return null
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header)
  return match?.[1] ?? null
}
