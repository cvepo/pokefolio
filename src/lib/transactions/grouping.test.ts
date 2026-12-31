import { describe, expect, it } from "vitest"
import type { LedgerTransaction } from "./ledger"
import { groupLedger, tradeEdgeSummaryFromRows } from "./grouping"

function tx(partial: Partial<LedgerTransaction> & Pick<LedgerTransaction, "id" | "type">): LedgerTransaction {
  return {
    portfolio_id: "p1",
    product_id: "prod-1",
    quantity: 1,
    price: 10,
    transaction_date: "2026-01-02",
    notes: null,
    created_at: "2026-01-02T12:00:00.000Z",
    source: "ui",
    product: {
      id: "prod-1",
      name: "Surging Sparks Booster Box",
      set_id: "sv",
      set_name: "Surging Sparks",
      tcgplayer_id: null,
      variant_id: "v1",
      current_price: 100,
      last_synced_at: null,
    },
    portfolio: { id: "p1", name: "Main" },
    ...partial,
  }
}

describe("groupLedger", () => {
  const rows = [
    tx({ id: "buy", type: "buy", transaction_date: "2026-12-30", quantity: 2, price: 40 }),
    tx({
      id: "out",
      type: "trade_out",
      trade_group_id: "g1",
      transaction_date: "2026-12-31",
      quantity: 16,
      price: 18,
      trade_market_price: 20,
      trade_cash_in: 75,
      trade_cash_out: 0,
      product_id: "tin",
      product: {
        id: "tin",
        name: "Eevee Tin",
        set_id: "misc",
        set_name: "Tins",
        tcgplayer_id: null,
        variant_id: "v-tin",
        current_price: 20,
        last_synced_at: null,
      },
    }),
    tx({
      id: "in",
      type: "trade_in",
      trade_group_id: "g1",
      transaction_date: "2026-12-31",
      quantity: 2,
      price: 100,
      trade_market_price: 110,
      trade_cash_in: 75,
      trade_cash_out: 0,
      product_id: "hh",
      product: {
        id: "hh",
        name: "Heavy Hitters",
        set_id: "misc",
        set_name: "Boxes",
        tcgplayer_id: null,
        variant_id: "v-hh",
        current_price: 110,
        last_synced_at: null,
      },
    }),
  ]

  it("keeps a flat newest-first list when grouping is off", () => {
    expect(groupLedger(rows, "none").map((group) => group.key)).toEqual(["out", "in", "buy"])
  })

  it("collapses trade legs into one group with cash and edge", () => {
    const groups = groupLedger(rows, "trade")
    expect(groups).toHaveLength(2)
    expect(groups[0].kind).toBe("trade")
    expect(groups[0].rows.map((row) => row.id)).toEqual(["out", "in"])
    expect(groups[0].cash_in).toBe(75)
    expect(groups[0].edge).toMatchObject({
      market_out: 320,
      market_in: 295,
      edge: -25,
    })
    expect(groups[1].kind).toBe("row")
  })

  it("groups by product with quantity and dollar subtotals", () => {
    const groups = groupLedger(rows, "product")
    const tin = groups.find((group) => group.key === "tin")
    expect(tin?.quantity).toBe(16)
    expect(tin?.dollars).toBe(288)
  })

  it("groups by date with quantity and dollar subtotals", () => {
    const groups = groupLedger(rows, "date")
    expect(groups.map((group) => group.key)).toEqual(["2026-12-31", "2026-12-30"])
    expect(groups[0].quantity).toBe(18)
    expect(groups[0].dollars).toBe(488)
  })
})

describe("tradeEdgeSummaryFromRows", () => {
  it("totals edge across visible trades", () => {
    const summary = tradeEdgeSummaryFromRows([
      tx({
        id: "out",
        type: "trade_out",
        trade_group_id: "g1",
        trade_market_price: 100,
      }),
      tx({
        id: "in",
        type: "trade_in",
        trade_group_id: "g1",
        trade_market_price: 120,
        product_id: "other",
      }),
    ])
    expect(summary.trade_count).toBe(1)
    expect(summary.total_edge).toBe(20)
    expect(summary.average_edge_percent).toBe(20)
  })
})
