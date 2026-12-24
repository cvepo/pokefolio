import type {
  Portfolio,
  Product,
  TradeAgreedBasis,
  TradeValuationMode,
  Transaction,
  TransactionSource,
  TransactionType,
} from "@/lib/supabase"

export type LedgerTypeFilter = "all" | "buy" | "sell" | "trade"
export type LedgerSourceFilter = "all" | TransactionSource

export type LedgerPortfolio = Pick<Portfolio, "id" | "name">

export type LedgerTransaction = Transaction & {
  product?: Product | null
  portfolio?: LedgerPortfolio | null
}

export type LedgerFilters = {
  type: LedgerTypeFilter
  source: LedgerSourceFilter
  query: string
}

export type LedgerKpis = {
  totalSpent: number
  totalProceeds: number
  netCashFlow: number
  transactionCount: number
}

export function transactionSource(tx: Pick<Transaction, "source">): TransactionSource {
  return tx.source ?? "ui"
}

export function isTradeType(type: TransactionType): boolean {
  return type === "trade_in" || type === "trade_out"
}

export function transactionTotal(tx: Pick<Transaction, "quantity" | "price">): number {
  return Number(tx.price) * tx.quantity
}

export function typeLabel(type: TransactionType): string {
  switch (type) {
    case "buy":
      return "Buy"
    case "sell":
      return "Sell"
    case "trade_in":
      return "Trade in"
    case "trade_out":
      return "Trade out"
  }
}

export function sortLedgerNewestFirst<T extends Pick<Transaction, "transaction_date" | "created_at">>(
  rows: T[]
): T[] {
  return [...rows].sort((a, b) => {
    const byDate = b.transaction_date.localeCompare(a.transaction_date)
    if (byDate !== 0) return byDate
    return (b.created_at ?? "").localeCompare(a.created_at ?? "")
  })
}

function matchesType(type: TransactionType, filter: LedgerTypeFilter): boolean {
  if (filter === "all") return true
  if (filter === "trade") return isTradeType(type)
  return type === filter
}

function haystack(tx: LedgerTransaction): string {
  return [
    tx.product?.name,
    tx.product?.set_name,
    tx.portfolio?.name,
    tx.notes,
    tx.product_id,
    tx.trade_group_id,
  ]
    .filter(Boolean)
    .join("\n")
    .toLocaleLowerCase()
}

export function filterLedger(rows: LedgerTransaction[], filters: LedgerFilters): LedgerTransaction[] {
  const needle = filters.query.trim().toLocaleLowerCase()
  return rows.filter((tx) => {
    if (!matchesType(tx.type, filters.type)) return false
    if (filters.source !== "all" && transactionSource(tx) !== filters.source) return false
    if (needle && !haystack(tx).includes(needle)) return false
    return true
  })
}

/**
 * Cash-flow KPIs for the currently visible ledger.
 *
 * Spent counts cash buys only; proceeds count cash sells only. Trade legs
 * move inventory without a cash settlement in this app, so they affect the
 * transaction count and not the cash totals.
 */
export function ledgerKpis(rows: Array<Pick<Transaction, "type" | "quantity" | "price">>): LedgerKpis {
  let totalSpent = 0
  let totalProceeds = 0
  for (const tx of rows) {
    const total = transactionTotal(tx)
    if (tx.type === "buy") totalSpent += total
    if (tx.type === "sell") totalProceeds += total
  }
  return {
    totalSpent,
    totalProceeds,
    netCashFlow: totalProceeds - totalSpent,
    transactionCount: rows.length,
  }
}

export function tradeValuationSummary(tx: Pick<
  Transaction,
  | "type"
  | "trade_group_id"
  | "trade_valuation_mode"
  | "trade_market_percent"
  | "trade_market_price"
  | "trade_agreed_value"
  | "trade_agreed_basis"
>): string | null {
  if (!isTradeType(tx.type) && !tx.trade_group_id) return null

  const parts: string[] = []
  if (tx.trade_group_id) parts.push(`Group ${tx.trade_group_id.slice(0, 8)}`)

  const mode = tx.trade_valuation_mode as TradeValuationMode | null | undefined
  if (mode === "market_percent") {
    const pct = tx.trade_market_percent != null ? `${Number(tx.trade_market_percent)}% of market` : "Market %"
    const market =
      tx.trade_market_price != null ? ` (mkt $${Number(tx.trade_market_price).toFixed(2)})` : ""
    parts.push(`${pct}${market}`)
  } else if (mode === "agreed_value") {
    const basis = (tx.trade_agreed_basis as TradeAgreedBasis | null | undefined) ?? "unit"
    const value =
      tx.trade_agreed_value != null ? `$${Number(tx.trade_agreed_value).toFixed(2)}` : "agreed value"
    parts.push(`Agreed ${value} / ${basis}`)
  }

  return parts.length ? parts.join(" · ") : "Trade"
}

export function asJoinedRecord<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}
