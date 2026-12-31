import type { Transaction } from "@/lib/supabase"
import { isTradeType } from "./ledger"

export type TradeCash = {
  cash_in: number
  cash_out: number
}

export type TradeEdgeLeg = Pick<
  Transaction,
  "type" | "quantity" | "trade_market_price" | "product_id"
> & {
  product_name?: string | null
}

export type TradeEdge = {
  market_out: number
  market_in: number
  cash_in: number
  cash_out: number
  /** Market value in minus market value out, including cash. */
  edge: number
  /** Edge as a percent of market value out. Null when nothing went out. */
  edge_percent: number | null
  complete: boolean
  missing_market_legs: number
}

export type TradeEdgeSummary = {
  trade_count: number
  complete_count: number
  total_market_out: number
  total_market_in: number
  total_cash_in: number
  total_cash_out: number
  total_edge: number
  /** Mean of per-trade edge percents, skipping trades with no market out. */
  average_edge_percent: number | null
  /** Total edge divided by total market out. */
  overall_edge_percent: number | null
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

export function roundPercent(value: number): number {
  return Math.round(value * 100) / 100
}

export function emptyTradeCash(): TradeCash {
  return { cash_in: 0, cash_out: 0 }
}

export function parseTradeCash(input: {
  cash_in?: unknown
  cash_out?: unknown
}): TradeCash | { error: string } {
  const cashIn = parseCashAmount(input.cash_in, "cash_in")
  if (typeof cashIn === "object") return cashIn
  const cashOut = parseCashAmount(input.cash_out, "cash_out")
  if (typeof cashOut === "object") return cashOut
  return { cash_in: cashIn, cash_out: cashOut }
}

function parseCashAmount(value: unknown, field: string): number | { error: string } {
  if (value == null || value === "") return 0
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value))
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { error: `${field} must be a non-negative number` }
  }
  return roundMoney(parsed)
}

export function isCashParseError(
  value: TradeCash | { error: string }
): value is { error: string } {
  return "error" in value
}

/**
 * Prefer the market price stored at trade time. Fall back to the price-history
 * snapshot on or before the trade date, then the product's current price.
 */
export function resolveTradeMarketPrice(opts: {
  stored?: number | null
  snapshot?: number | null
  current?: number | null
}): number | null {
  if (opts.stored != null && Number.isFinite(Number(opts.stored))) {
    return roundMoney(Number(opts.stored))
  }
  if (opts.snapshot != null && Number.isFinite(Number(opts.snapshot))) {
    return roundMoney(Number(opts.snapshot))
  }
  if (opts.current != null && Number.isFinite(Number(opts.current))) {
    return roundMoney(Number(opts.current))
  }
  return null
}

export function pickMarketPriceForTradeDate(opts: {
  tradeDate: string
  today: string
  snapshot?: number | null
  current?: number | null
}): number | null {
  if (opts.tradeDate >= opts.today) {
    if (opts.current != null && Number.isFinite(Number(opts.current))) {
      return roundMoney(Number(opts.current))
    }
    return resolveTradeMarketPrice({ snapshot: opts.snapshot })
  }
  return resolveTradeMarketPrice({ snapshot: opts.snapshot, current: opts.current })
}

function legMarketValue(leg: TradeEdgeLeg): number | null {
  if (!isTradeType(leg.type)) return null
  if (leg.trade_market_price == null || !Number.isFinite(Number(leg.trade_market_price))) {
    return null
  }
  return Number(leg.trade_market_price) * Number(leg.quantity)
}

/**
 * Trade edge is a market-value measurement, independent of FIFO cost basis.
 *
 * market out = market value of items traded away + cash paid
 * market in  = market value of items received + cash received
 * edge       = market in − market out
 */
export function computeTradeEdge(
  legs: TradeEdgeLeg[],
  cash: TradeCash = emptyTradeCash()
): TradeEdge {
  let marketOutItems = 0
  let marketInItems = 0
  let missing = 0

  for (const leg of legs) {
    if (!isTradeType(leg.type)) continue
    const value = legMarketValue(leg)
    if (value == null) {
      missing += 1
      continue
    }
    if (leg.type === "trade_out") marketOutItems += value
    if (leg.type === "trade_in") marketInItems += value
  }

  const cashIn = roundMoney(cash.cash_in)
  const cashOut = roundMoney(cash.cash_out)
  const marketOut = roundMoney(marketOutItems + cashOut)
  const marketIn = roundMoney(marketInItems + cashIn)
  const edge = roundMoney(marketIn - marketOut)
  const edgePercent = marketOut > 0 ? roundPercent((edge / marketOut) * 100) : null

  return {
    market_out: marketOut,
    market_in: marketIn,
    cash_in: cashIn,
    cash_out: cashOut,
    edge,
    edge_percent: edgePercent,
    complete: missing === 0,
    missing_market_legs: missing,
  }
}

export function summarizeTradeEdges(edges: TradeEdge[]): TradeEdgeSummary {
  let totalMarketOut = 0
  let totalMarketIn = 0
  let totalCashIn = 0
  let totalCashOut = 0
  let totalEdge = 0
  let completeCount = 0
  const percents: number[] = []

  for (const edge of edges) {
    totalMarketOut += edge.market_out
    totalMarketIn += edge.market_in
    totalCashIn += edge.cash_in
    totalCashOut += edge.cash_out
    totalEdge += edge.edge
    if (edge.complete) completeCount += 1
    if (edge.edge_percent != null) percents.push(edge.edge_percent)
  }

  const average =
    percents.length === 0
      ? null
      : roundPercent(percents.reduce((sum, value) => sum + value, 0) / percents.length)
  const overall =
    totalMarketOut > 0 ? roundPercent((totalEdge / totalMarketOut) * 100) : null

  return {
    trade_count: edges.length,
    complete_count: completeCount,
    total_market_out: roundMoney(totalMarketOut),
    total_market_in: roundMoney(totalMarketIn),
    total_cash_in: roundMoney(totalCashIn),
    total_cash_out: roundMoney(totalCashOut),
    total_edge: roundMoney(totalEdge),
    average_edge_percent: average,
    overall_edge_percent: overall,
  }
}

export function cashFromGroup(
  group: { cash_in?: number | null; cash_out?: number | null } | null | undefined
): TradeCash {
  return {
    cash_in: roundMoney(Number(group?.cash_in ?? 0)),
    cash_out: roundMoney(Number(group?.cash_out ?? 0)),
  }
}
