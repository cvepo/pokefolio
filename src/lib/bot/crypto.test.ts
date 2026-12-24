import { describe, expect, it } from "vitest"
import { extractBearerToken, generateBotApiKey, hashBotApiKey, hashesEqual } from "./crypto"

describe("bot API key hashing", () => {
  it("hashes the same token to the same SHA-256 hex digest", () => {
    const token = "pkb_test-token"
    expect(hashBotApiKey(token)).toBe(hashBotApiKey(token))
    expect(hashBotApiKey(token)).toMatch(/^[0-9a-f]{64}$/)
  })

  it("does not hash two different tokens to the same digest", () => {
    expect(hashBotApiKey("pkb_one")).not.toBe(hashBotApiKey("pkb_two"))
  })

  it("accepts matching hashes and rejects mismatches in constant time", () => {
    const hash = hashBotApiKey("pkb_secret")
    expect(hashesEqual(hash, hashBotApiKey("pkb_secret"))).toBe(true)
    expect(hashesEqual(hash, hashBotApiKey("pkb_other"))).toBe(false)
    expect(hashesEqual(hash, "abcd")).toBe(false)
    expect(hashesEqual("", hash)).toBe(false)
  })

  it("mints a prefixed token whose stored form is only the hash", () => {
    const minted = generateBotApiKey()
    expect(minted.token.startsWith("pkb_")).toBe(true)
    expect(minted.hash).toBe(hashBotApiKey(minted.token))
    expect(minted.hash).not.toContain(minted.token)
  })

  it("extracts a Bearer token and ignores other schemes", () => {
    expect(extractBearerToken("Bearer pkb_abc")).toBe("pkb_abc")
    expect(extractBearerToken("bearer pkb_abc")).toBe("pkb_abc")
    expect(extractBearerToken("Basic abc")).toBeNull()
    expect(extractBearerToken(null)).toBeNull()
  })
})
