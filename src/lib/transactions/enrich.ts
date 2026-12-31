import { buildPriceIndex, fetchAllPriceSnapshots, priceOnOrBefore } from "@/lib/price-lookup"
import type { TradeGroup, Transaction } from "@/lib/supabase"
import { isTradeType } from "./ledger"

type TradeCashFields = {
  trade_cash_in?: number | null
  trade_cash_out?: number | null
}
import { resolveTradeMarketPrice } from "./trade-edge"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SbClient = any

export async function loadTradeGroups(
  supabase: SbClient,
  tradeGroupIds?: string[]
): Promise<Map<string, TradeGroup>> {
  if (tradeGroupIds && tradeGroupIds.length === 0) return new Map()
  try {
    let query = supabase.from("trade_groups").select("*")
    if (tradeGroupIds) query = query.in("id", tradeGroupIds)
    const { data, error } = await query
    if (error) return new Map()
    return new Map(((data ?? []) as TradeGroup[]).map((row) => [row.id, normalizeTradeGroup(row)]))
  } catch {
    return new Map()
  }
}

export function normalizeTradeGroup(row: TradeGroup): TradeGroup {
  return {
    ...row,
    cash_in: Number(row.cash_in ?? 0),
    cash_out: Number(row.cash_out ?? 0),
  }
}

export async function enrichTradeMarketPrices<T extends Transaction>(
  supabase: SbClient,
  rows: T[]
): Promise<T[]> {
  const missing = rows.filter(
    (tx) => isTradeType(tx.type) && (tx.trade_market_price == null || !Number.isFinite(Number(tx.trade_market_price)))
  )
  if (missing.length === 0) {
    return rows.map((tx) =>
      tx.trade_market_price == null ? tx : { ...tx, trade_market_price: Number(tx.trade_market_price) }
    )
  }

  const productIds = [...new Set(missing.map((tx) => tx.product_id))]
  const snapshots = await fetchAllPriceSnapshots(supabase, productIds)
  const index = buildPriceIndex(snapshots)

  return rows.map((tx) => {
    if (!isTradeType(tx.type)) return tx
    if (tx.trade_market_price != null && Number.isFinite(Number(tx.trade_market_price))) {
      return { ...tx, trade_market_price: Number(tx.trade_market_price) }
    }
    const snapshot = priceOnOrBefore(index, tx.product_id, tx.transaction_date)
    const product = "product" in tx ? (tx as T & { product?: { current_price?: number | null } | null }).product : null
    const current = product?.current_price == null ? null : Number(product.current_price)
    const market = resolveTradeMarketPrice({
      stored: tx.trade_market_price,
      snapshot,
      current,
    })
    return market == null ? tx : { ...tx, trade_market_price: market }
  })
}

export function attachTradeCash<T extends Transaction & TradeCashFields>(
  rows: T[],
  groups: Map<string, TradeGroup>
): Array<T & TradeCashFields> {
  return rows.map((tx) => {
    if (!tx.trade_group_id) return tx
    const group = groups.get(tx.trade_group_id)
    return {
      ...tx,
      trade_cash_in: group ? Number(group.cash_in) : Number(tx.trade_cash_in ?? 0),
      trade_cash_out: group ? Number(group.cash_out) : Number(tx.trade_cash_out ?? 0),
    }
  })
}

export async function enrichLedgerTrades<T extends Transaction & TradeCashFields>(
  supabase: SbClient,
  rows: T[]
): Promise<Array<T & TradeCashFields>> {
  const withMarket = await enrichTradeMarketPrices(supabase, rows)
  const groupIds = [
    ...new Set(withMarket.map((tx) => tx.trade_group_id).filter((id): id is string => Boolean(id))),
  ]
  const groups = await loadTradeGroups(supabase, groupIds)
  return attachTradeCash(withMarket, groups)
}
