import { describe, expect, it } from "vitest"
import { requireScope, type BotActor } from "./auth"

const reader: BotActor = { kind: "bot", keyId: "k1", name: "reader", scopes: ["read"] }
const writer: BotActor = { kind: "bot", keyId: "k2", name: "writer", scopes: ["write"] }
const both: BotActor = { kind: "bot", keyId: "k3", name: "both", scopes: ["read", "write"] }

describe("bot key scopes", () => {
  it("lets a read key read and blocks writes", () => {
    expect(requireScope(reader, "read")).toBeNull()
    expect(requireScope(reader, "write")).toEqual({ error: "Forbidden", status: 403 })
  })

  it("lets a write key read and write", () => {
    expect(requireScope(writer, "read")).toBeNull()
    expect(requireScope(writer, "write")).toBeNull()
    expect(requireScope(both, "write")).toBeNull()
  })
})
