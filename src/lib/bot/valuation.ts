import type { TradeAgreedBasis, TradeValuationMode } from "@/lib/supabase"

export type TradeValuationInput =
  | { mode: "market_percent"; percent: number }
  | { mode: "agreed_value"; value: number; basis?: TradeAgreedBasis }

export type ComputedTradeValuation = {
  mode: TradeValuationMode
  unitPrice: number
  marketPercent: number | null
  marketPrice: number | null
  agreedValue: number | null
  agreedBasis: TradeAgreedBasis | null
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Convert a trade valuation into the per-unit `price` FIFO uses.
 *
 * market_percent: unit cost = current market × (percent / 100).
 *   80 means 80% of market, 100 means full market.
 * agreed_value: an explicit trade value, either per unit or for the whole line.
 */
export function computeTradeValuation(
  input: TradeValuationInput,
  quantity: number,
  marketPrice: number | null
): ComputedTradeValuation | { error: string } {
  if (!Number.isInteger(quantity) || quantity < 1) {
    return { error: "quantity must be a positive integer" }
  }

  if (input.mode === "market_percent") {
    const percent = Number(input.percent)
    if (!Number.isFinite(percent) || percent <= 0) {
      return { error: "market_percent must be a positive number (e.g. 80 for 80%)" }
    }
    if (marketPrice == null || !Number.isFinite(marketPrice) || marketPrice < 0) {
      return { error: "No current market price is available for this product" }
    }
    return {
      mode: "market_percent",
      unitPrice: roundMoney(marketPrice * (percent / 100)),
      marketPercent: percent,
      marketPrice: roundMoney(marketPrice),
      agreedValue: null,
      agreedBasis: null,
    }
  }

  const value = Number(input.value)
  if (!Number.isFinite(value) || value < 0) {
    return { error: "agreed_value must be a non-negative number" }
  }
  const basis: TradeAgreedBasis = input.basis ?? "unit"
  const unitPrice = basis === "total" ? value / quantity : value
  return {
    mode: "agreed_value",
    unitPrice: roundMoney(unitPrice),
    marketPercent: null,
    marketPrice: marketPrice == null ? null : roundMoney(marketPrice),
    agreedValue: roundMoney(value),
    agreedBasis: basis,
  }
}

export function parseTradeValuation(raw: unknown): TradeValuationInput | { error: string } {
  if (!raw || typeof raw !== "object") {
    return { error: "valuation is required (market_percent or agreed_value)" }
  }
  const body = raw as Record<string, unknown>
  const mode = body.mode
  if (mode === "market_percent") {
    return { mode, percent: Number(body.percent) }
  }
  if (mode === "agreed_value") {
    const basis = body.basis === "total" ? "total" : "unit"
    return { mode, value: Number(body.value), basis }
  }
  return { error: "valuation.mode must be 'market_percent' or 'agreed_value'" }
}
