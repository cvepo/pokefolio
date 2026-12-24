import type { Product } from "@/lib/supabase"

export type ProductCandidate = Pick<
  Product,
  "id" | "name" | "set_id" | "set_name" | "tcgplayer_id" | "current_price"
>

export type ProductMatch =
  | { status: "matched"; product: ProductCandidate }
  | { status: "ambiguous"; candidates: ProductCandidate[] }
  | { status: "none" }

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ")
}

function toCandidate(product: Product): ProductCandidate {
  return {
    id: product.id,
    name: product.name,
    set_id: product.set_id,
    set_name: product.set_name,
    tcgplayer_id: product.tcgplayer_id,
    current_price: product.current_price == null ? null : Number(product.current_price),
  }
}

/**
 * Match a free-text query against the cached products table.
 *
 * Exact id / tcgplayer id / exact name win when unique. Otherwise every
 * substring hit is returned so the caller can refuse to guess.
 */
export function matchCachedProducts(products: Product[], query: string): ProductMatch {
  const needle = normalize(query)
  if (!needle) return { status: "none" }

  const exactId = products.filter(
    (product) =>
      normalize(product.id) === needle ||
      (product.tcgplayer_id != null && normalize(product.tcgplayer_id) === needle)
  )
  if (exactId.length === 1) return { status: "matched", product: toCandidate(exactId[0]) }
  if (exactId.length > 1) {
    return { status: "ambiguous", candidates: exactId.map(toCandidate) }
  }

  const exactName = products.filter((product) => normalize(product.name) === needle)
  if (exactName.length === 1) return { status: "matched", product: toCandidate(exactName[0]) }
  if (exactName.length > 1) {
    return { status: "ambiguous", candidates: exactName.map(toCandidate) }
  }

  const partial = products.filter((product) => {
    const haystack = `${product.name} ${product.set_name} ${product.id}`.toLowerCase()
    return haystack.includes(needle)
  })
  if (partial.length === 1) return { status: "matched", product: toCandidate(partial[0]) }
  if (partial.length > 1) {
    return { status: "ambiguous", candidates: partial.map(toCandidate) }
  }
  return { status: "none" }
}
