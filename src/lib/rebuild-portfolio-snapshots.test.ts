import { describe, expect, it } from "vitest"
import type { Transaction } from "@/lib/supabase"
import { buildPortfolioSnapshotRows } from "./rebuild-portfolio-snapshots"

function buy(date: string, quantity: number, price: number): Transaction {
  return {
    id: `buy-${date}`,
    portfolio_id: "portfolio-1",
    product_id: "black-bolt",
    type: "buy",
    quantity,
    price,
    transaction_date: date,
    notes: null,
    created_at: `${date}T12:00:00.000Z`,
  }
}

describe("buildPortfolioSnapshotRows", () => {
  const purchaseDate = "2026-12-22"
  const today = "2026-12-26"
  const transactions = [buy(purchaseDate, 2, 60)]

  const pricesFromPurchase = [
    { product_id: "black-bolt", snapshot_date: "2026-12-22", price: 61 },
    { product_id: "black-bolt", snapshot_date: "2026-12-23", price: 62 },
    { product_id: "black-bolt", snapshot_date: "2026-12-24", price: 62 },
    { product_id: "black-bolt", snapshot_date: "2026-12-25", price: 63 },
    { product_id: "black-bolt", snapshot_date: "2026-12-26", price: 64 },
  ]

  const pricesWithYearBackfill = [
    { product_id: "black-bolt", snapshot_date: "2025-12-26", price: 40 },
    { product_id: "black-bolt", snapshot_date: "2026-06-01", price: 50 },
    ...pricesFromPurchase,
  ]

  it("starts the portfolio chart on the purchase date even when product prices go back a year", () => {
    const rows = buildPortfolioSnapshotRows(transactions, pricesWithYearBackfill, today)

    expect(rows.map((row) => row.snapshot_date)).toEqual([
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
    ])
    expect(rows.some((row) => row.snapshot_date < purchaseDate)).toBe(false)
  })

  it("does not change held-period portfolio values when older product prices are stored", () => {
    const clipped = buildPortfolioSnapshotRows(transactions, pricesFromPurchase, today)
    const fullYear = buildPortfolioSnapshotRows(transactions, pricesWithYearBackfill, today)

    expect(fullYear).toEqual(clipped)
    expect(fullYear[0]).toEqual({
      portfolio_id: "portfolio-1",
      total_value: 122,
      snapshot_date: "2026-12-22",
    })
  })
})
