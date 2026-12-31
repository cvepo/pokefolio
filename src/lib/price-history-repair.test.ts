import { describe, expect, it } from "vitest"
import {
  earliestAcquisitionByProduct,
  historyLooksClippedToPurchase,
  selectProductsForHistoryBackfill,
  summarizeSnapshots,
} from "./price-history-repair"

function days(productId: string, start: string, count: number) {
  const rows: Array<{ product_id: string; snapshot_date: string }> = []
  const cursor = new Date(`${start}T00:00:00Z`)
  for (let i = 0; i < count; i++) {
    rows.push({ product_id: productId, snapshot_date: cursor.toISOString().slice(0, 10) })
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return rows
}

describe("selectProductsForHistoryBackfill", () => {
  const recentCutoff = "2026-11-26"

  it("repairs recently imported products whose clipped history is only about a week long", () => {
    const products = [
      { id: "black-bolt", price_history_backfilled_at: null },
      { id: "white-flare", price_history_backfilled_at: null },
    ]
    const summaries = summarizeSnapshots(
      [...days("black-bolt", "2026-12-22", 5), ...days("white-flare", "2026-12-24", 3)],
      recentCutoff
    )

    expect(
      selectProductsForHistoryBackfill({
        products,
        summaries,
        earliestAcquisitionByProduct: {
          "black-bolt": "2026-12-22",
          "white-flare": "2026-12-24",
        },
        backfillColumnAvailable: true,
      }).map((product) => product.id)
    ).toEqual(["white-flare", "black-bolt"])
  })

  it("still repairs a product that already has dense recent prices but never stored a 1y backfill", () => {
    const products = [
      { id: "held-for-months", price_history_backfilled_at: null },
      { id: "already-full", price_history_backfilled_at: "2026-12-01T00:00:00.000Z" },
    ]
    const summaries = summarizeSnapshots(
      [...days("held-for-months", "2026-10-01", 87), ...days("already-full", "2025-12-26", 366)],
      recentCutoff
    )

    expect(
      selectProductsForHistoryBackfill({
        products,
        summaries,
        earliestAcquisitionByProduct: {
          "held-for-months": "2026-10-01",
          "already-full": "2026-03-01",
        },
        backfillColumnAvailable: true,
      }).map((product) => product.id)
    ).toEqual(["held-for-months"])
  })

  it("falls back to sparse or purchase-clipped short history when the timestamp column is missing", () => {
    const products = [{ id: "recent-import" }, { id: "long-hold" }]
    const summaries = summarizeSnapshots(
      [...days("recent-import", "2026-12-22", 5), ...days("long-hold", "2026-06-01", 200)],
      recentCutoff
    )

    expect(
      selectProductsForHistoryBackfill({
        products,
        summaries,
        earliestAcquisitionByProduct: {
          "recent-import": "2026-12-22",
          "long-hold": "2026-06-01",
        },
        backfillColumnAvailable: false,
      }).map((product) => product.id)
    ).toEqual(["recent-import"])
  })
})

describe("history repair helpers", () => {
  it("treats trade-ins as acquisitions when finding the first hold date", () => {
    expect(
      earliestAcquisitionByProduct([
        { product_id: "p1", type: "sell", transaction_date: "2026-01-01" },
        { product_id: "p1", type: "trade_in", transaction_date: "2026-12-24" },
        { product_id: "p1", type: "buy", transaction_date: "2026-12-26" },
      ])
    ).toEqual({ p1: "2026-12-24" })
  })

  it("detects history that still starts on the purchase date", () => {
    expect(historyLooksClippedToPurchase("2026-12-22", "2026-12-22")).toBe(true)
    expect(historyLooksClippedToPurchase("2025-12-26", "2026-12-22")).toBe(false)
  })
})
