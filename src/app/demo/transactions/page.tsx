"use client"

import { useMemo, useState } from "react"
import { TransactionsView, type ProductChoice, type TransactionDraft } from "@/components/transactions/transactions-view"
import { useDemoStore } from "@/lib/demo/use-demo-store"
import type { LedgerTransaction } from "@/lib/transactions/ledger"

export default function DemoTransactionsPage() {
  const store = useDemoStore()
  const portfolios = store.getPortfolios()
  const [scope, setScope] = useState("all")

  const rows = useMemo<LedgerTransaction[]>(() => {
    const portfolioById = new Map(portfolios.map((p) => [p.id, p]))
    return store.getTransactions(scope === "all" ? undefined : scope).map((tx) => {
      const product = store.getProduct(tx.product_id)
      const portfolio = portfolioById.get(tx.portfolio_id)
      return {
        ...tx,
        source: "ui",
        product: product
          ? {
              id: product.id,
              name: product.name,
              set_id: product.set_id,
              set_name: product.set_name,
              tcgplayer_id: product.tcgplayer_id,
              variant_id: product.variant_id,
              current_price: product.current_price,
              last_synced_at: null,
            }
          : undefined,
        portfolio: portfolio ? { id: portfolio.id, name: portfolio.name } : null,
      }
    })
  }, [store, store.revision, portfolios, scope])

  async function searchProducts(query: string): Promise<ProductChoice[]> {
    return store.searchProducts(query, 20).map((product) => ({
      id: product.id,
      name: product.name,
      set_name: product.set_name,
      current_price: product.current_price,
    }))
  }

  async function handleAdd(draft: TransactionDraft) {
    const result = store.addTransaction({
      portfolioId: draft.portfolioId,
      productId: draft.productId,
      type: draft.type,
      quantity: draft.quantity,
      price: draft.price,
      date: draft.date,
      notes: draft.notes,
    })
    if (!result.ok) throw new Error(result.error)
  }

  async function handleDelete(id: string) {
    store.deleteTransaction(id)
  }

  return (
    <TransactionsView
      portfolios={portfolios.map((p) => ({ id: p.id, name: p.name }))}
      scope={scope}
      onScopeChange={setScope}
      rows={rows}
      today={store.today}
      canEdit={false}
      searchProducts={searchProducts}
      onAdd={handleAdd}
      onDelete={handleDelete}
    />
  )
}
