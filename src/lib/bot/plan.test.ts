import { describe, expect, it } from "vitest"
import type { Product, Transaction } from "@/lib/supabase"
import { findIdempotentReplay, previewBuySell, previewTrade } from "./plan"
import { computeTradeValuation } from "./valuation"

const product: Product = {
  id: "sv-151-etb",
  name: "151 Elite Trainer Box",
  set_id: "sv-151",
  set_name: "151",
  tcgplayer_id: "111",
  variant_id: "sv-151-etb_sealed",
  current_price: 100,
  last_synced_at: null,
}

function tx(
  id: string,
  type: Transaction["type"],
  quantity: number,
  price: number,
  extra: Partial<Transaction> = {}
): Transaction {
  return {
    id,
    portfolio_id: "p1",
    product_id: product.id,
    type,
    quantity,
    price,
    transaction_date: "2026-01-01",
    notes: null,
    created_at: "2026-01-01T12:00:00.000Z",
    ...extra,
  }
}

describe("dry-run and idempotency planning", () => {
  it("previews a buy without requiring a database write", () => {
    const preview = previewBuySell({
      existing: [],
      product,
      portfolioId: "p1",
      type: "buy",
      quantity: 2,
      price: 90,
      transactionDate: "2026-02-01",
      notes: "from Collectr",
      source: "bot",
      idempotencyKey: "buy-1",
      dryRun: true,
    })
    expect(preview).toMatchObject({
      dry_run: true,
      idempotent_replay: false,
      resulting_holding: { netQty: 2, avgCostRemaining: 90 },
    })
  })

  it("blocks a dry-run sell that would oversell", () => {
    const preview = previewBuySell({
      existing: [tx("buy-1", "buy", 1, 50)],
      product,
      portfolioId: "p1",
      type: "sell",
      quantity: 2,
      price: 80,
      transactionDate: "2026-02-01",
      notes: null,
      source: "bot",
      idempotencyKey: null,
      dryRun: true,
    })
    expect(preview).toEqual({ error: "Cannot sell 2 — only 1 held." })
  })

  it("replays an existing idempotency key instead of planning a second insert", () => {
    const existing = [tx("buy-1", "buy", 1, 50, { idempotency_key: "same-key", source: "bot" })]
    expect(findIdempotentReplay(existing, "same-key")).toEqual(existing)
    expect(findIdempotentReplay(existing, "other")).toBeNull()
  })

  it("replays every leg of a trade that shares a group", () => {
    const existing = [
      tx("out-1", "trade_out", 1, 80, {
        trade_group_id: "g1",
        idempotency_key: "trade-1",
      }),
      tx("in-1", "trade_in", 1, 70, { trade_group_id: "g1", product_id: "other" }),
    ]
    const replay = findIdempotentReplay(existing, "trade-1")
    expect(replay?.map((row) => row.id)).toEqual(["out-1", "in-1"])
  })

  it("previews trade cost basis from market percent and agreed value", () => {
    const outValuation = computeTradeValuation({ mode: "market_percent", percent: 80 }, 1, 100)
    const inValuation = computeTradeValuation({ mode: "agreed_value", value: 75, basis: "unit" }, 1, 90)
    if ("error" in outValuation || "error" in inValuation) throw new Error("valuation failed")

    const preview = previewTrade({
      portfolioId: "p1",
      transactionDate: "2026-03-01",
      notes: null,
      source: "bot",
      idempotencyKey: "trade-2",
      dryRun: true,
      tradeGroupId: "g2",
      outgoing: [
        {
          product,
          quantity: 1,
          valuation: outValuation,
          notes: null,
          existing: [tx("buy-1", "buy", 1, 60)],
        },
      ],
      incoming: [
        {
          product: { ...product, id: "other", name: "Other", current_price: 90 },
          quantity: 1,
          valuation: inValuation,
          notes: null,
          existing: [],
        },
      ],
    })

    expect(preview).toMatchObject({
      dry_run: true,
      out: [{ transaction: { type: "trade_out", price: 80, trade_market_price: 100 } }],
      in: [{ transaction: { type: "trade_in", price: 75, trade_market_price: 90 } }],
      edge: { market_out: 100, market_in: 90, edge: -10, complete: true },
    })
  })

  it("includes cash in the trade preview edge without changing cost basis", () => {
    const outValuation = computeTradeValuation({ mode: "agreed_value", value: 18, basis: "unit" }, 16, 20)
    const inValuation = computeTradeValuation({ mode: "agreed_value", value: 100, basis: "unit" }, 2, 110)
    if ("error" in outValuation || "error" in inValuation) throw new Error("valuation failed")

    const preview = previewTrade({
      portfolioId: "p1",
      transactionDate: "2026-12-31",
      notes: null,
      source: "bot",
      idempotencyKey: "tin-trade",
      dryRun: true,
      tradeGroupId: "g-tin",
      cash: { cash_in: 75, cash_out: 0 },
      outgoing: [
        {
          product: { ...product, id: "tin", name: "Eevee Tin", current_price: 20 },
          quantity: 16,
          valuation: outValuation,
          notes: null,
          existing: [tx("buy-tin", "buy", 16, 15, { product_id: "tin" })],
        },
      ],
      incoming: [
        {
          product: { ...product, id: "hh", name: "Heavy Hitters", current_price: 110 },
          quantity: 2,
          valuation: inValuation,
          notes: null,
          existing: [],
        },
      ],
    })

    expect(preview).toMatchObject({
      cash_in: 75,
      out: [{ transaction: { price: 18, trade_market_price: 20 } }],
      in: [{ transaction: { price: 100, trade_market_price: 110 } }],
      edge: { market_out: 320, market_in: 295, cash_in: 75, edge: -25 },
    })
  })
})
