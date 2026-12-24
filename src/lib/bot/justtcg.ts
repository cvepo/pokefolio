import { supabase } from "@/lib/supabase-server"
import type { Product } from "@/lib/supabase"

type JustTcgCard = {
  id: string
  name: string
  set: string
  set_name: string
  tcgplayerId: string
  variants: Array<{
    id: string
    condition: string
    price: number
  }>
}

const isSealed = (condition: string) => condition === "S" || condition === "Sealed"

/**
 * Live JustTCG search used only when the cached products table cannot answer.
 * Successful hits are upserted into `products` so later bot calls stay cached.
 */
export async function searchJustTcgAndCache(query: string): Promise<Product[]> {
  const apiKey = process.env.JUSTTCG_API_KEY
  if (!apiKey) throw new Error("JUSTTCG_API_KEY is not configured")

  const url = new URL("https://api.justtcg.com/v1/cards")
  url.searchParams.set("q", query)
  url.searchParams.set("game", "pokemon")
  url.searchParams.set("condition", "S")

  const res = await fetch(url.toString(), {
    headers: { "x-api-key": apiKey },
    next: { revalidate: 0 },
  })
  if (!res.ok) {
    throw new Error("JustTCG API error")
  }

  const result = await res.json()
  const cards = ((result.data ?? []) as JustTcgCard[]).filter((card) =>
    card.variants.some((variant) => isSealed(variant.condition))
  )

  const rows: Product[] = cards.map((card) => {
    const sealed = card.variants.find((variant) => isSealed(variant.condition))!
    return {
      id: card.id,
      name: card.name,
      set_id: card.set,
      set_name: card.set_name,
      tcgplayer_id: card.tcgplayerId ?? null,
      variant_id: sealed.id,
      current_price: sealed.price ?? null,
      last_synced_at: new Date().toISOString(),
    }
  })

  if (rows.length > 0) {
    await supabase.from("products").upsert(rows, { onConflict: "id" })
  }
  return rows
}
