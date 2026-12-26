import { describe, expect, it } from "vitest"
import { priceHistoryToSnapshotRows } from "./backfill"

function unixUtc(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 1000
}

describe("priceHistoryToSnapshotRows", () => {
  it("keeps points from before a recent purchase date", () => {
    const rows = priceHistoryToSnapshotRows("black-bolt-etb", [
      { t: unixUtc("2025-12-26"), p: 48 },
      { t: unixUtc("2026-06-01"), p: 52 },
      { t: unixUtc("2026-12-22"), p: 61 },
      { t: unixUtc("2026-12-26"), p: 63 },
    ])

    expect(rows.map((row) => row.snapshot_date)).toEqual([
      "2025-12-26",
      "2026-06-01",
      "2026-12-22",
      "2026-12-26",
    ])
    expect(rows[0]).toEqual({
      product_id: "black-bolt-etb",
      price: 48,
      snapshot_date: "2025-12-26",
    })
  })

  it("drops invalid points and keeps the last price for a duplicated date", () => {
    const rows = priceHistoryToSnapshotRows("p1", [
      { t: unixUtc("2026-12-22"), p: 10 },
      { t: Number.NaN, p: 11 },
      { t: unixUtc("2026-12-23"), p: Number.NaN },
      { t: unixUtc("2026-12-22"), p: 12 },
    ])

    expect(rows).toEqual([
      { product_id: "p1", price: 12, snapshot_date: "2026-12-22" },
    ])
  })
})
