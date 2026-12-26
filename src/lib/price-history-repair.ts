import { isAcquisition } from "@/lib/holdings"
import type { TransactionType } from "@/lib/supabase"

/** A product with at least this many snapshots in the trailing 30 days has
 * healthy recent coverage. */
export const HEALTHY_SNAPSHOTS_30D = 20

/** Cap per sync so repair stays inside JustTCG's rate limit and the 60s ceiling. */
export const MAX_BACKFILL_PER_RUN = 4

/**
 * Fallback when `products.price_history_backfilled_at` is not migrated yet.
 * Recently imported holdings with ~1 week of clipped history sit well below this.
 */
export const FALLBACK_SHORT_HISTORY_SNAPSHOTS = 30

export type HistoryRepairProduct = {
  id: string
  price_history_backfilled_at?: string | null
}

export type SnapshotSummary = {
  recentCount: number
  totalCount: number
  earliestDate: string | null
}

export type AcquisitionTx = {
  product_id: string
  type: TransactionType | string
  transaction_date: string
}

export function summarizeSnapshots(
  rows: Array<{ product_id: string; snapshot_date: string }>,
  recentCutoff: string
): Map<string, SnapshotSummary> {
  const summaries = new Map<string, SnapshotSummary>()
  for (const row of rows) {
    const current = summaries.get(row.product_id) ?? {
      recentCount: 0,
      totalCount: 0,
      earliestDate: null,
    }
    current.totalCount += 1
    if (row.snapshot_date >= recentCutoff) current.recentCount += 1
    if (current.earliestDate == null || row.snapshot_date < current.earliestDate) {
      current.earliestDate = row.snapshot_date
    }
    summaries.set(row.product_id, current)
  }
  return summaries
}

export function earliestAcquisitionByProduct(txs: AcquisitionTx[]): Record<string, string> {
  const earliest: Record<string, string> = {}
  for (const tx of txs) {
    if (!isAcquisition(tx.type as TransactionType)) continue
    const curr = earliest[tx.product_id]
    if (!curr || tx.transaction_date < curr) earliest[tx.product_id] = tx.transaction_date
  }
  return earliest
}

export function historyLooksClippedToPurchase(
  earliestSnapshotDate: string | null,
  earliestAcquisitionDate: string | null
): boolean {
  if (!earliestSnapshotDate) return true
  if (!earliestAcquisitionDate) return false
  return earliestSnapshotDate >= earliestAcquisitionDate
}

/**
 * Pick products whose stored history is too thin for a 1-year product chart.
 *
 * When the backfill timestamp column exists, any held product that has never
 * completed a 1y JustTCG backfill is eligible, plus anything whose last 30
 * days are sparse. Without that column, fall back to sparse recent history
 * or a short series that still starts on the purchase date.
 */
export function selectProductsForHistoryBackfill<T extends HistoryRepairProduct>(opts: {
  products: T[]
  summaries: Map<string, SnapshotSummary>
  earliestAcquisitionByProduct: Record<string, string>
  backfillColumnAvailable: boolean
  limit?: number
}): T[] {
  const limit = opts.limit ?? MAX_BACKFILL_PER_RUN

  const ranked = opts.products
    .map((product) => {
      const summary = opts.summaries.get(product.id) ?? {
        recentCount: 0,
        totalCount: 0,
        earliestDate: null,
      }
      const sparse = summary.recentCount < HEALTHY_SNAPSHOTS_30D
      const neverBackfilled =
        opts.backfillColumnAvailable && product.price_history_backfilled_at == null
      const clippedShortHistory =
        !opts.backfillColumnAvailable &&
        summary.totalCount < FALLBACK_SHORT_HISTORY_SNAPSHOTS &&
        historyLooksClippedToPurchase(
          summary.earliestDate,
          opts.earliestAcquisitionByProduct[product.id] ?? null
        )
      return {
        product,
        recentCount: summary.recentCount,
        needsBackfill: sparse || neverBackfilled || clippedShortHistory,
      }
    })
    .filter((row) => row.needsBackfill)
    .sort((a, b) => a.recentCount - b.recentCount)

  return ranked.slice(0, limit).map((row) => row.product)
}
