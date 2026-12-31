import { describe, expect, it } from "vitest"
import {
  filterLedger,
  ledgerKpis,
  sortLedgerNewestFirst,
  tradeValuationSummary,
  type LedgerTransaction,
} from "./ledger"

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

describe("ledger helpers", () => {
  it("sorts newest first, using created_at as the tiebreaker", () => {
    const rows = sortLedgerNewestFirst([
      tx({ id: "old", type: "buy", transaction_date: "2026-01-01", created_at: "2026-01-01T10:00:00.000Z" }),
      tx({ id: "newer-same-day", type: "sell", transaction_date: "2026-01-02", created_at: "2026-01-02T18:00:00.000Z" }),
      tx({ id: "older-same-day", type: "buy", transaction_date: "2026-01-02", created_at: "2026-01-02T09:00:00.000Z" }),
    ])
    expect(rows.map((row) => row.id)).toEqual(["newer-same-day", "older-same-day", "old"])
  })

  it("filters by type, source, and product/notes search", () => {
    const rows = [
      tx({ id: "buy", type: "buy", source: "ui", notes: "LGS pickup" }),
      tx({ id: "sell", type: "sell", source: "bot", notes: "eBay" }),
      tx({
        id: "trade",
        type: "trade_out",
        source: "import",
        notes: "binder swap",
        product: {
          id: "prod-2",
          name: "30th Celebration Tin",
          set_id: "misc",
          set_name: "Miscellaneous",
          tcgplayer_id: null,
          variant_id: "v2",
          current_price: 40,
          last_synced_at: null,
        },
      }),
    ]

    expect(filterLedger(rows, { type: "sell", source: "all", query: "" }).map((row) => row.id)).toEqual(["sell"])
    expect(filterLedger(rows, { type: "trade", source: "all", query: "" }).map((row) => row.id)).toEqual(["trade"])
    expect(filterLedger(rows, { type: "all", source: "bot", query: "" }).map((row) => row.id)).toEqual(["sell"])
    expect(filterLedger(rows, { type: "all", source: "all", query: "tin" }).map((row) => row.id)).toEqual(["trade"])
    expect(filterLedger(rows, { type: "all", source: "all", query: "lgs" }).map((row) => row.id)).toEqual(["buy"])
  })

  it("computes cash KPIs from buys, sells, and trade cash once per group", () => {
    const kpis = ledgerKpis([
      tx({ id: "b", type: "buy", quantity: 2, price: 50 }),
      tx({ id: "s", type: "sell", quantity: 1, price: 80 }),
      tx({
        id: "t-out",
        type: "trade_out",
        quantity: 1,
        price: 40,
        trade_group_id: "g1",
        trade_cash_in: 75,
        trade_cash_out: 0,
      }),
      tx({
        id: "t-in",
        type: "trade_in",
        quantity: 1,
        price: 40,
        trade_group_id: "g1",
        trade_cash_in: 75,
        trade_cash_out: 0,
      }),
    ])
    expect(kpis).toEqual({
      totalSpent: 100,
      totalProceeds: 155,
      netCashFlow: 55,
      transactionCount: 4,
    })
  })

  it("summarizes trade group and valuation details", () => {
    expect(
      tradeValuationSummary({
        type: "trade_in",
        trade_group_id: "abcdef12-3456",
        trade_valuation_mode: "market_percent",
        trade_market_percent: 85,
        trade_market_price: 120,
        trade_agreed_value: null,
        trade_agreed_basis: null,
      })
    ).toBe("Group abcdef12 · 85% of market (mkt $120.00)")
  })
})
