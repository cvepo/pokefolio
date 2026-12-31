import { describe, expect, it } from "vitest"
import {
  computeTradeEdge,
  parseTradeCash,
  pickMarketPriceForTradeDate,
  resolveTradeMarketPrice,
  summarizeTradeEdges,
} from "./trade-edge"

describe("computeTradeEdge", () => {
  it("measures market in minus market out", () => {
    const edge = computeTradeEdge([
      { type: "trade_out", quantity: 1, trade_market_price: 100, product_id: "out" },
      { type: "trade_in", quantity: 1, trade_market_price: 90, product_id: "in" },
    ])
    expect(edge).toMatchObject({
      market_out: 100,
      market_in: 90,
      cash_in: 0,
      cash_out: 0,
      edge: -10,
      edge_percent: -10,
      complete: true,
    })
  })

  it("includes cash received on the Dec 31 tin-trade shape", () => {
    const edge = computeTradeEdge(
      [
        { type: "trade_out", quantity: 16, trade_market_price: 20, product_id: "eevee-tin" },
        { type: "trade_in", quantity: 2, trade_market_price: 110, product_id: "heavy-hitters" },
      ],
      { cash_in: 75, cash_out: 0 }
    )
    expect(edge.market_out).toBe(320)
    expect(edge.market_in).toBe(295)
    expect(edge.edge).toBe(-25)
    expect(edge.edge_percent).toBe(-7.81)
    expect(edge.cash_in).toBe(75)
  })

  it("treats cash paid as market value out", () => {
    const edge = computeTradeEdge(
      [{ type: "trade_in", quantity: 1, trade_market_price: 80, product_id: "in" }],
      { cash_in: 0, cash_out: 50 }
    )
    expect(edge.market_out).toBe(50)
    expect(edge.market_in).toBe(80)
    expect(edge.edge).toBe(30)
    expect(edge.edge_percent).toBe(60)
  })

  it("ignores FIFO cost basis and uses stored market prices", () => {
    const edge = computeTradeEdge([
      {
        type: "trade_out",
        quantity: 2,
        trade_market_price: 40,
        product_id: "tin",
      },
      {
        type: "trade_in",
        quantity: 1,
        trade_market_price: 100,
        product_id: "box",
      },
    ])
    expect(edge.market_out).toBe(80)
    expect(edge.market_in).toBe(100)
    expect(edge.edge).toBe(20)
  })

  it("marks the trade incomplete when a leg has no market price", () => {
    const edge = computeTradeEdge([
      { type: "trade_out", quantity: 1, trade_market_price: 50, product_id: "out" },
      { type: "trade_in", quantity: 1, trade_market_price: null, product_id: "in" },
    ])
    expect(edge.complete).toBe(false)
    expect(edge.missing_market_legs).toBe(1)
    expect(edge.market_out).toBe(50)
    expect(edge.market_in).toBe(0)
  })
})

describe("summarizeTradeEdges", () => {
  it("returns a running total and average edge percent", () => {
    const summary = summarizeTradeEdges([
      computeTradeEdge([
        { type: "trade_out", quantity: 1, trade_market_price: 100, product_id: "a" },
        { type: "trade_in", quantity: 1, trade_market_price: 110, product_id: "b" },
      ]),
      computeTradeEdge(
        [
          { type: "trade_out", quantity: 1, trade_market_price: 50, product_id: "c" },
          { type: "trade_in", quantity: 1, trade_market_price: 40, product_id: "d" },
        ],
        { cash_in: 20, cash_out: 0 }
      ),
    ])
    expect(summary.trade_count).toBe(2)
    expect(summary.total_edge).toBe(20)
    expect(summary.average_edge_percent).toBe(15)
    expect(summary.overall_edge_percent).toBe(13.33)
    expect(summary.total_cash_in).toBe(20)
  })
})

describe("market price fallback", () => {
  it("prefers the stored trade-time market price", () => {
    expect(resolveTradeMarketPrice({ stored: 12.5, snapshot: 10, current: 9 })).toBe(12.5)
  })

  it("falls back to the snapshot, then current price", () => {
    expect(resolveTradeMarketPrice({ stored: null, snapshot: 10, current: 9 })).toBe(10)
    expect(resolveTradeMarketPrice({ stored: null, snapshot: null, current: 9 })).toBe(9)
  })

  it("uses current price for a trade dated today", () => {
    expect(
      pickMarketPriceForTradeDate({
        tradeDate: "2026-12-31",
        today: "2026-12-31",
        snapshot: 18,
        current: 21,
      })
    ).toBe(21)
  })

  it("uses the snapshot for a historical trade date", () => {
    expect(
      pickMarketPriceForTradeDate({
        tradeDate: "2026-12-26",
        today: "2026-12-31",
        snapshot: 18,
        current: 21,
      })
    ).toBe(18)
  })
})

describe("parseTradeCash", () => {
  it("defaults missing cash to zero", () => {
    expect(parseTradeCash({})).toEqual({ cash_in: 0, cash_out: 0 })
  })

  it("rejects negative cash", () => {
    expect(parseTradeCash({ cash_in: -1 })).toEqual({
      error: "cash_in must be a non-negative number",
    })
  })
})
