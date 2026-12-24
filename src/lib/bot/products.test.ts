import { describe, expect, it } from "vitest"
import type { Product } from "@/lib/supabase"
import { matchCachedProducts } from "./products"

function product(partial: Partial<Product> & Pick<Product, "id" | "name">): Product {
  return {
    set_id: "set",
    set_name: "Test Set",
    tcgplayer_id: null,
    variant_id: `${partial.id}_sealed`,
    current_price: 100,
    last_synced_at: null,
    ...partial,
  }
}

const catalog = [
  product({ id: "sv-151-etb", name: "151 Elite Trainer Box", set_name: "151", tcgplayer_id: "111" }),
  product({
    id: "sv-151-upc",
    name: "151 Ultra Premium Collection",
    set_name: "151",
    tcgplayer_id: "222",
  }),
  product({
    id: "prismatic-etb",
    name: "Prismatic Evolutions Elite Trainer Box",
    set_name: "Prismatic Evolutions",
    tcgplayer_id: "333",
  }),
]

describe("matchCachedProducts", () => {
  it("matches a unique product id", () => {
    expect(matchCachedProducts(catalog, "sv-151-etb")).toMatchObject({
      status: "matched",
      product: { id: "sv-151-etb" },
    })
  })

  it("matches a unique exact name", () => {
    expect(matchCachedProducts(catalog, "151 Elite Trainer Box")).toMatchObject({
      status: "matched",
      product: { id: "sv-151-etb" },
    })
  })

  it("returns candidates instead of guessing when several products match", () => {
    const result = matchCachedProducts(catalog, "Elite Trainer Box")
    expect(result.status).toBe("ambiguous")
    if (result.status === "ambiguous") {
      expect(result.candidates.map((candidate) => candidate.id).sort()).toEqual([
        "prismatic-etb",
        "sv-151-etb",
      ])
    }
  })

  it("returns none when the cache has no hit", () => {
    expect(matchCachedProducts(catalog, "Crown Zenith")).toEqual({ status: "none" })
  })
})
