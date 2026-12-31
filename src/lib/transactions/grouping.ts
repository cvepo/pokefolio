import {
  isTradeType,
  sortLedgerNewestFirst,
  transactionTotal,
  type LedgerGroupBy,
  type LedgerTransaction,
} from "./ledger"
import {
  cashFromGroup,
  computeTradeEdge,
  summarizeTradeEdges,
  type TradeEdge,
  type TradeEdgeSummary,
} from "./trade-edge"

export type LedgerGroupKind = "row" | "trade" | "product" | "date"

export type LedgerGroup = {
  key: string
  kind: LedgerGroupKind
  label: string
  sublabel: string | null
  date: string | null
  rows: LedgerTransaction[]
  quantity: number
  dollars: number
  cash_in: number
  cash_out: number
  edge: TradeEdge | null
}

export function groupLedger(rows: LedgerTransaction[], groupBy: LedgerGroupBy): LedgerGroup[] {
  const sorted = sortLedgerNewestFirst(rows)
  if (groupBy === "none") {
    return sorted.map((tx) => singletonGroup(tx))
  }
  if (groupBy === "trade") {
    return groupByTrade(sorted)
  }
  if (groupBy === "product") {
    return groupByKey(sorted, (tx) => tx.product_id, (groupRows) => {
      const first = groupRows[0]
      return {
        kind: "product" as const,
        label: first.product?.name ?? first.product_id,
        sublabel: first.product?.set_name ?? first.portfolio?.name ?? null,
      }
    })
  }
  return groupByKey(sorted, (tx) => tx.transaction_date.slice(0, 10), (groupRows) => ({
    kind: "date" as const,
    label: groupRows[0].transaction_date.slice(0, 10),
    sublabel: `${groupRows.length} transaction${groupRows.length === 1 ? "" : "s"}`,
  }))
}

export function tradeEdgeSummaryFromRows(rows: LedgerTransaction[]): TradeEdgeSummary {
  const groups = groupByTrade(sortLedgerNewestFirst(rows)).filter((group) => group.kind === "trade")
  return summarizeTradeEdges(groups.map((group) => group.edge).filter((edge): edge is TradeEdge => edge != null))
}

export function uniqueTradeGroups(rows: LedgerTransaction[]): LedgerGroup[] {
  return groupByTrade(sortLedgerNewestFirst(rows)).filter((group) => group.kind === "trade")
}

function singletonGroup(tx: LedgerTransaction): LedgerGroup {
  return {
    key: tx.id,
    kind: "row",
    label: tx.product?.name ?? tx.product_id,
    sublabel: tx.product?.set_name ?? null,
    date: tx.transaction_date,
    rows: [tx],
    quantity: tx.quantity,
    dollars: transactionTotal(tx),
    cash_in: 0,
    cash_out: 0,
    edge: null,
  }
}

function groupByTrade(rows: LedgerTransaction[]): LedgerGroup[] {
  const trades = new Map<string, LedgerTransaction[]>()
  const groups: LedgerGroup[] = []
  const seen = new Set<string>()

  for (const tx of rows) {
    if (isTradeType(tx.type) && tx.trade_group_id) {
      const list = trades.get(tx.trade_group_id) ?? []
      list.push(tx)
      trades.set(tx.trade_group_id, list)
    }
  }

  for (const tx of rows) {
    if (isTradeType(tx.type) && tx.trade_group_id) {
      if (seen.has(tx.trade_group_id)) continue
      seen.add(tx.trade_group_id)
      groups.push(tradeGroup(tx.trade_group_id, trades.get(tx.trade_group_id) ?? [tx]))
      continue
    }
    groups.push(singletonGroup(tx))
  }

  return groups
}

function tradeGroup(tradeGroupId: string, rows: LedgerTransaction[]): LedgerGroup {
  const ordered = [...rows].sort((a, b) => {
    if (a.type !== b.type) return a.type === "trade_out" ? -1 : 1
    return (a.product?.name ?? a.product_id).localeCompare(b.product?.name ?? b.product_id)
  })
  const first = ordered[0]
  const cash = cashFromGroup({
    cash_in: first.trade_cash_in,
    cash_out: first.trade_cash_out,
  })
  const edge = computeTradeEdge(ordered, cash)
  const outNames = ordered
    .filter((tx) => tx.type === "trade_out")
    .map((tx) => `${tx.quantity}× ${tx.product?.name ?? tx.product_id}`)
  const inNames = ordered
    .filter((tx) => tx.type === "trade_in")
    .map((tx) => `${tx.quantity}× ${tx.product?.name ?? tx.product_id}`)
  const cashBits = [
    cash.cash_in > 0 ? `+$${cash.cash_in.toFixed(2)} cash` : null,
    cash.cash_out > 0 ? `−$${cash.cash_out.toFixed(2)} cash` : null,
  ].filter(Boolean)

  return {
    key: tradeGroupId,
    kind: "trade",
    label: "Trade",
    sublabel: [...outNames, "→", ...inNames, ...cashBits].join(" "),
    date: first.transaction_date,
    rows: ordered,
    quantity: ordered.reduce((sum, tx) => sum + tx.quantity, 0),
    dollars: ordered.reduce((sum, tx) => sum + transactionTotal(tx), 0),
    cash_in: cash.cash_in,
    cash_out: cash.cash_out,
    edge,
  }
}

function groupByKey(
  rows: LedgerTransaction[],
  keyFor: (tx: LedgerTransaction) => string,
  describe: (rows: LedgerTransaction[]) => { kind: LedgerGroupKind; label: string; sublabel: string | null }
): LedgerGroup[] {
  const buckets = new Map<string, LedgerTransaction[]>()
  const order: string[] = []
  for (const tx of rows) {
    const key = keyFor(tx)
    if (!buckets.has(key)) {
      buckets.set(key, [])
      order.push(key)
    }
    buckets.get(key)!.push(tx)
  }

  return order.map((key) => {
    const groupRows = buckets.get(key) ?? []
    const meta = describe(groupRows)
    return {
      key,
      kind: meta.kind,
      label: meta.label,
      sublabel: meta.sublabel,
      date: groupRows[0]?.transaction_date ?? null,
      rows: groupRows,
      quantity: groupRows.reduce((sum, tx) => sum + tx.quantity, 0),
      dollars: groupRows.reduce((sum, tx) => sum + transactionTotal(tx), 0),
      cash_in: 0,
      cash_out: 0,
      edge: null,
    }
  })
}
