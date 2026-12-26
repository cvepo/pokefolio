import { supabase } from "@/lib/supabase-server"

export type PriceHistoryPoint = { t: number; p: number }

export type PriceSnapshotRow = {
  product_id: string
  price: number
  snapshot_date: string
}

/**
 * Convert JustTCG `{ t, p }` points into `price_snapshots` rows.
 * Keeps the full returned window — product charts need history from before
 * the user's purchase date. Duplicate dates keep the last point.
 */
export function priceHistoryToSnapshotRows(
  productId: string,
  history: PriceHistoryPoint[]
): PriceSnapshotRow[] {
  const byDate = new Map<string, PriceSnapshotRow>()
  for (const entry of history) {
    if (entry?.p == null || !Number.isFinite(entry.p) || !Number.isFinite(entry.t)) continue
    const snapshot_date = new Date(entry.t * 1000).toISOString().split("T")[0]
    byDate.set(snapshot_date, {
      product_id: productId,
      price: entry.p,
      snapshot_date,
    })
  }
  return [...byDate.values()]
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  if (error.code === "42703" || error.code === "PGRST204") return true
  return /price_history_backfilled_at|column .* does not exist|schema cache/i.test(error.message ?? "")
}

async function markPriceHistoryBackfilled(productId: string): Promise<void> {
  const { error } = await supabase
    .from("products")
    .update({ price_history_backfilled_at: new Date().toISOString() })
    .eq("id", productId)
  if (error && !isMissingColumnError(error)) {
    console.warn(`[backfill] could not mark ${productId} as backfilled: ${error.message}`)
  }
}

/**
 * Fetches up to 1 year of price history from JustTCG for a product variant
 * and upserts every returned point into price_snapshots.
 * Safe to call fire-and-forget; errors are silently swallowed so they never
 * block the primary request.
 *
 * Returns true when history was written. Portfolio value charts still start
 * at the purchase date — that cutoff lives in snapshot rebuild, not here.
 */
export async function backfillPriceHistory(
  productId: string,
  variantId: string
): Promise<boolean> {
  const apiKey = process.env.JUSTTCG_API_KEY
  if (!apiKey || !variantId) return false

  try {
    const url = new URL("https://api.justtcg.com/v1/cards")
    url.searchParams.set("variantId", variantId)
    url.searchParams.set("include_price_history", "true")
    // SDK exposes camelCase but JustTCG's URL params follow snake_case for the
    // include_*/duration knobs. Set both to be safe across API versions.
    url.searchParams.set("price_history_duration", "1y")
    url.searchParams.set("priceHistoryDuration", "1y")
    url.searchParams.set("game", "pokemon")

    const res = await fetch(url.toString(), {
      headers: { "x-api-key": apiKey },
      next: { revalidate: 0 },
    })
    if (!res.ok) return false

    const result = await res.json()
    const cards: Array<{
      id: string
      variants?: Array<{
        id: string
        condition: string
        priceHistory?: Array<{ t: number; p: number }> | null
      }>
    }> = result.data ?? []

    const card = cards.find((c) => c.id === productId) ?? cards[0]
    if (!card) return false

    const variant = card.variants?.find(
      (v) => v.id === variantId || v.condition === "S" || v.condition === "Sealed"
    )
    const rows = priceHistoryToSnapshotRows(productId, variant?.priceHistory ?? [])
    if (!rows.length) return false

    const { error } = await supabase.from("price_snapshots").upsert(rows, {
      onConflict: "product_id,snapshot_date",
    })
    if (error) return false

    await markPriceHistoryBackfilled(productId)
    return true
  } catch {
    // non-critical — never block the calling request
    return false
  }
}
