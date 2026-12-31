import {
  checkOversell,
  checkTradeOut,
  computeHoldings,
  type Holdings,
} from "@/lib/holdings"
import type { Product, Transaction } from "@/lib/supabase"
import {
  computeTradeEdge,
  emptyTradeCash,
  type TradeCash,
  type TradeEdge,
} from "@/lib/transactions/trade-edge"
import {
  computeTradeValuation,
  parseTradeValuation,
  type ComputedTradeValuation,
  type TradeValuationInput,
} from "./valuation"
import type { ProductCandidate } from "./products"

export type DryRunFlag = { dry_run?: boolean }

export type PlannedTransaction = {
  portfolio_id: string
  product_id: string
  type: Transaction["type"]
  quantity: number
  price: number
  transaction_date: string
  notes: string | null
  source: "bot" | "import"
  idempotency_key: string | null
  trade_group_id: string | null
  trade_valuation_mode: ComputedTradeValuation["mode"] | null
  trade_market_percent: number | null
  trade_market_price: number | null
  trade_agreed_value: number | null
  trade_agreed_basis: ComputedTradeValuation["agreedBasis"]
}

export type TransactionPreview = {
  dry_run: boolean
  idempotent_replay: boolean
  matched_product: ProductCandidate
  transaction: PlannedTransaction
  resulting_holding: Holdings
}

export type TradeLegInput = {
  product_id?: string
  query?: string
  quantity: number
  valuation?: unknown
  notes?: string | null
}

export type ResolvedTradeLeg = {
  product: Product
  quantity: number
  valuation: ComputedTradeValuation
  notes: string | null
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

export function parsePositiveInt(value: unknown, field: string): number | { error: string } {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10)
  if (!Number.isInteger(parsed) || parsed < 1) {
    return { error: `${field} must be a positive integer` }
  }
  return parsed
}

export function parseNonNegativeNumber(value: unknown, field: string): number | { error: string } {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""))
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { error: `${field} must be a non-negative number` }
  }
  return parsed
}

export function isError<T>(value: T | { error: string }): value is { error: string } {
  return typeof value === "object" && value !== null && "error" in value
}

/**
 * If this idempotency key already produced a write, return those rows so a
 * retry can replay the original result instead of inserting again.
 */
export function findIdempotentReplay(
  transactions: Transaction[],
  idempotencyKey: string | null | undefined
): Transaction[] | null {
  if (!idempotencyKey) return null
  const hit = transactions.find((tx) => tx.idempotency_key === idempotencyKey)
  if (!hit) return null
  if (hit.trade_group_id) {
    return transactions.filter((tx) => tx.trade_group_id === hit.trade_group_id)
  }
  return [hit]
}

export function previewBuySell(opts: {
  existing: Transaction[]
  product: Product
  portfolioId: string
  type: "buy" | "sell"
  quantity: number
  price: number
  transactionDate: string
  notes: string | null
  source: "bot" | "import"
  idempotencyKey: string | null
  dryRun: boolean
}): TransactionPreview | { error: string } {
  if (opts.type === "sell") {
    const oversell = checkOversell(opts.existing, opts.quantity)
    if (oversell) return { error: oversell }
  }

  const planned: PlannedTransaction = {
    portfolio_id: opts.portfolioId,
    product_id: opts.product.id,
    type: opts.type,
    quantity: opts.quantity,
    price: opts.price,
    transaction_date: opts.transactionDate,
    notes: opts.notes,
    source: opts.source,
    idempotency_key: opts.idempotencyKey,
    trade_group_id: null,
    trade_valuation_mode: null,
    trade_market_percent: null,
    trade_market_price: null,
    trade_agreed_value: null,
    trade_agreed_basis: null,
  }

  const simulated: Transaction = {
    id: "dry-run",
    created_at: `${opts.transactionDate}T12:00:00.000Z`,
    ...planned,
  }

  return {
    dry_run: opts.dryRun,
    idempotent_replay: false,
    matched_product: {
      id: opts.product.id,
      name: opts.product.name,
      set_id: opts.product.set_id,
      set_name: opts.product.set_name,
      tcgplayer_id: opts.product.tcgplayer_id,
      current_price: opts.product.current_price == null ? null : Number(opts.product.current_price),
    },
    transaction: planned,
    resulting_holding: computeHoldings([...opts.existing, simulated]),
  }
}

export function resolveTradeLegValuation(
  raw: unknown,
  fallback: unknown,
  quantity: number,
  product: Product,
  marketPrice?: number | null
): ComputedTradeValuation | { error: string } {
  const parsed = parseTradeValuation(raw ?? fallback)
  if (isError(parsed)) return parsed
  const market =
    marketPrice !== undefined
      ? marketPrice
      : product.current_price == null
        ? null
        : Number(product.current_price)
  if (market == null || !Number.isFinite(market) || market < 0) {
    return { error: `No market price is available for ${product.name} on the trade date` }
  }
  return computeTradeValuation(parsed, quantity, market)
}

export function previewTrade(opts: {
  portfolioId: string
  transactionDate: string
  notes: string | null
  source: "bot" | "import"
  idempotencyKey: string | null
  dryRun: boolean
  tradeGroupId: string
  cash?: TradeCash
  outgoing: Array<ResolvedTradeLeg & { existing: Transaction[] }>
  incoming: Array<ResolvedTradeLeg & { existing: Transaction[] }>
}):
  | {
      dry_run: boolean
      idempotent_replay: boolean
      trade_group_id: string
      cash_in: number
      cash_out: number
      edge: TradeEdge
      out: Array<{ product: ProductCandidate; transaction: PlannedTransaction; resulting_holding: Holdings }>
      in: Array<{ product: ProductCandidate; transaction: PlannedTransaction; resulting_holding: Holdings }>
    }
  | { error: string } {
  if (opts.outgoing.length === 0 && opts.incoming.length === 0) {
    return { error: "A trade needs at least one incoming or outgoing item" }
  }

  const out = []
  for (const [index, leg] of opts.outgoing.entries()) {
    const blocked = checkTradeOut(leg.existing, leg.quantity)
    if (blocked) return { error: blocked }
    const planned = plannedTradeLeg({
      ...opts,
      leg,
      type: "trade_out",
      stampKey: index === 0 && opts.incoming.length === 0,
    })
    const simulated: Transaction = {
      id: `dry-run-out-${index}`,
      created_at: `${opts.transactionDate}T12:00:00.000Z`,
      ...planned,
    }
    out.push({
      product: candidate(leg.product),
      transaction: planned,
      resulting_holding: computeHoldings([...leg.existing, simulated]),
    })
  }

  const incoming = []
  for (const [index, leg] of opts.incoming.entries()) {
    const planned = plannedTradeLeg({
      ...opts,
      leg,
      type: "trade_in",
      stampKey: index === 0,
    })
    const simulated: Transaction = {
      id: `dry-run-in-${index}`,
      created_at: `${opts.transactionDate}T12:00:00.000Z`,
      ...planned,
    }
    incoming.push({
      product: candidate(leg.product),
      transaction: planned,
      resulting_holding: computeHoldings([...leg.existing, simulated]),
    })
  }

  const cash = opts.cash ?? emptyTradeCash()
  const edge = computeTradeEdge(
    [...out, ...incoming].map((leg) => ({
      type: leg.transaction.type,
      quantity: leg.transaction.quantity,
      trade_market_price: leg.transaction.trade_market_price,
      product_id: leg.transaction.product_id,
    })),
    cash
  )

  return {
    dry_run: opts.dryRun,
    idempotent_replay: false,
    trade_group_id: opts.tradeGroupId,
    cash_in: cash.cash_in,
    cash_out: cash.cash_out,
    edge,
    out,
    in: incoming,
  }
}

function plannedTradeLeg(opts: {
  portfolioId: string
  transactionDate: string
  notes: string | null
  source: "bot" | "import"
  idempotencyKey: string | null
  tradeGroupId: string
  type: "trade_in" | "trade_out"
  stampKey: boolean
  leg: ResolvedTradeLeg
}): PlannedTransaction {
  return {
    portfolio_id: opts.portfolioId,
    product_id: opts.leg.product.id,
    type: opts.type,
    quantity: opts.leg.quantity,
    price: opts.leg.valuation.unitPrice,
    transaction_date: opts.transactionDate,
    notes: opts.leg.notes ?? opts.notes,
    source: opts.source,
    idempotency_key: opts.stampKey ? opts.idempotencyKey : null,
    trade_group_id: opts.tradeGroupId,
    trade_valuation_mode: opts.leg.valuation.mode,
    trade_market_percent: opts.leg.valuation.marketPercent,
    trade_market_price: opts.leg.valuation.marketPrice,
    trade_agreed_value: opts.leg.valuation.agreedValue,
    trade_agreed_basis: opts.leg.valuation.agreedBasis,
  }
}

function candidate(product: Product): ProductCandidate {
  return {
    id: product.id,
    name: product.name,
    set_id: product.set_id,
    set_name: product.set_name,
    tcgplayer_id: product.tcgplayer_id,
    current_price: product.current_price == null ? null : Number(product.current_price),
  }
}

export type { TradeValuationInput }
