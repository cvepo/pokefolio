"use client"

import { useCallback, useEffect, useState } from "react"
import { TransactionsView, type ProductChoice, type TransactionDraft, type TransactionPatch } from "@/components/transactions/transactions-view"
import { apiFetch } from "@/lib/base-path"
import type { LedgerTransaction } from "@/lib/transactions/ledger"
import type { Portfolio } from "@/lib/supabase"

export default function TransactionsPage() {
  const [portfolios, setPortfolios] = useState<Portfolio[]>([])
  const [scope, setScope] = useState("all")
  const [rows, setRows] = useState<LedgerTransaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (portfolioScope: string) => {
    setLoading(true)
    setError(null)
    try {
      const url =
        portfolioScope === "all"
          ? "/api/transactions"
          : `/api/transactions?portfolioId=${encodeURIComponent(portfolioScope)}`
      const res = await apiFetch(url)
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error ?? "Failed to load transactions")
      setRows(Array.isArray(data) ? data : [])
    } catch (e) {
      setRows([])
      setError(e instanceof Error ? e.message : "Failed to load transactions")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    apiFetch("/api/portfolios")
      .then((r) => r.json())
      .then((data) => setPortfolios(Array.isArray(data) ? data : []))
      .catch(() => setPortfolios([]))
  }, [])

  useEffect(() => {
    void load(scope)
  }, [load, scope])

  async function searchProducts(query: string): Promise<ProductChoice[]> {
    const cached = await apiFetch(`/api/products?q=${encodeURIComponent(query)}`)
    const cachedBody = await cached.json()
    if (!cached.ok) throw new Error(cachedBody?.error ?? "Product search failed")
    const hits = Array.isArray(cachedBody?.data) ? (cachedBody.data as ProductChoice[]) : []
    if (hits.length > 0) return hits

    const live = await apiFetch(`/api/search?q=${encodeURIComponent(query)}`)
    const liveBody = await live.json()
    if (!live.ok) throw new Error(liveBody?.error ?? "Catalog search failed")
    return ((liveBody?.data ?? []) as Array<{
      id: string
      name: string
      set_name: string
      variants?: Array<{ condition: string; price: number }>
    }>).map((card) => {
      const sealed = card.variants?.find((v) => v.condition === "S" || v.condition === "Sealed")
      return {
        id: card.id,
        name: card.name,
        set_name: card.set_name,
        current_price: sealed?.price ?? null,
      }
    })
  }

  async function handleAdd(draft: TransactionDraft) {
    const res = await apiFetch(`/api/portfolios/${draft.portfolioId}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        product_id: draft.productId,
        type: draft.type,
        quantity: draft.quantity,
        price: draft.price,
        transaction_date: draft.date,
        notes: draft.notes,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error ?? "Failed to record transaction")
    await load(scope)
  }

  async function handleEdit(id: string, patch: TransactionPatch) {
    const res = await apiFetch(`/api/transactions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error ?? "Failed to update")
    await load(scope)
  }

  async function handleDelete(id: string) {
    const res = await apiFetch(`/api/transactions/${id}`, { method: "DELETE" })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error ?? "Failed to delete")
    await load(scope)
  }

  async function handleDeleteTrade(tradeGroupId: string) {
    const res = await apiFetch(`/api/trades/${tradeGroupId}`, { method: "DELETE" })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error ?? "Failed to delete trade")
    await load(scope)
  }

  async function handleUpdateTradeCash(
    tradeGroupId: string,
    cash: { cash_in: number; cash_out: number }
  ) {
    const res = await apiFetch(`/api/trades/${tradeGroupId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cash),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error ?? "Failed to update trade cash")
    await load(scope)
  }

  return (
    <TransactionsView
      portfolios={portfolios.map((p) => ({ id: p.id, name: p.name }))}
      scope={scope}
      onScopeChange={setScope}
      rows={rows}
      loading={loading}
      error={error}
      today={new Date().toISOString().split("T")[0]}
      productHref={(productId) => `/products/${encodeURIComponent(productId)}`}
      searchProducts={searchProducts}
      onAdd={handleAdd}
      onEdit={handleEdit}
      onDelete={handleDelete}
      onDeleteTrade={handleDeleteTrade}
      onUpdateTradeCash={handleUpdateTradeCash}
    />
  )
}
