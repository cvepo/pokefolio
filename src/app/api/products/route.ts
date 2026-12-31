import { NextResponse } from "next/server"
import { supabase } from "@/lib/supabase-server"
import type { Product } from "@/lib/supabase"

/**
 * GET /api/products?q=
 *
 * Cache-only product lookup for recording a transaction. Does not spend
 * JustTCG quota — live catalog search stays on /api/search.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const q = searchParams.get("q")?.trim() ?? ""
  if (!q) return NextResponse.json({ data: [] })

  const { data, error } = await supabase.from("products").select("*")
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const needle = q.toLocaleLowerCase()
  const matches = ((data ?? []) as Product[])
    .filter((product) =>
      `${product.name} ${product.set_name} ${product.id}`.toLocaleLowerCase().includes(needle)
    )
    .slice(0, 20)
    .map((product) => ({
      id: product.id,
      name: product.name,
      set_name: product.set_name,
      tcgplayer_id: product.tcgplayer_id,
      current_price: product.current_price == null ? null : Number(product.current_price),
    }))

  return NextResponse.json({ data: matches })
}
