"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { ArrowLeftRight, Pencil, Plus, Search, Trash2 } from "lucide-react"
import { PortfolioSwitcher, type PortfolioOption } from "@/components/dashboard/portfolio-switcher"
import {
  filterLedger,
  isTradeType,
  ledgerKpis,
  sortLedgerNewestFirst,
  tradeValuationSummary,
  transactionSource,
  transactionTotal,
  typeLabel,
  type LedgerFilters,
  type LedgerSourceFilter,
  type LedgerTransaction,
  type LedgerTypeFilter,
} from "@/lib/transactions/ledger"
import { cn, formatCurrency, formatSignedCurrency } from "@/lib/utils"

export type ProductChoice = {
  id: string
  name: string
  set_name: string
  current_price: number | null
}

export type TransactionDraft = {
  portfolioId: string
  productId: string
  type: "buy" | "sell"
  quantity: number
  price: number
  date: string
  notes: string | null
}

export type TransactionPatch = {
  quantity: number
  price: number
  transaction_date: string
  notes: string | null
}

type TransactionsViewProps = {
  portfolios: PortfolioOption[]
  scope: string
  onScopeChange: (value: string) => void
  rows: LedgerTransaction[]
  loading?: boolean
  error?: string | null
  today: string
  productHref?: (productId: string) => string
  canEdit?: boolean
  searchProducts: (query: string) => Promise<ProductChoice[]>
  onAdd: (draft: TransactionDraft) => Promise<void>
  onEdit?: (id: string, patch: TransactionPatch) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

const TYPE_FILTERS: Array<{ id: LedgerTypeFilter; label: string }> = [
  { id: "all", label: "All types" },
  { id: "buy", label: "Buy" },
  { id: "sell", label: "Sell" },
  { id: "trade", label: "Trade" },
]

const SOURCE_FILTERS: Array<{ id: LedgerSourceFilter; label: string }> = [
  { id: "all", label: "All sources" },
  { id: "ui", label: "UI" },
  { id: "bot", label: "Bot" },
  { id: "import", label: "Import" },
]

export function TransactionsView({
  portfolios,
  scope,
  onScopeChange,
  rows,
  loading = false,
  error = null,
  today,
  productHref,
  canEdit = true,
  searchProducts,
  onAdd,
  onEdit,
  onDelete,
}: TransactionsViewProps) {
  const [filters, setFilters] = useState<LedgerFilters>({ type: "all", source: "all", query: "" })
  const [showAdd, setShowAdd] = useState(false)
  const [editing, setEditing] = useState<LedgerTransaction | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const visible = useMemo(
    () => sortLedgerNewestFirst(filterLedger(rows, filters)),
    [rows, filters]
  )
  const kpis = useMemo(() => ledgerKpis(visible), [visible])

  async function handleDelete(tx: LedgerTransaction) {
    const name = tx.product?.name ?? tx.product_id
    if (!confirm(`Delete this ${typeLabel(tx.type).toLowerCase()} of ${name}?`)) return
    setActionError(null)
    setBusyId(tx.id)
    try {
      await onDelete(tx.id)
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Failed to delete")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ArrowLeftRight size={22} />
            Transactions
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Full buy, sell, and trade ledger for the selected portfolio scope
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <PortfolioSwitcher
            value={scope}
            onChange={onScopeChange}
            portfolios={portfolios}
          />
          <button
            type="button"
            onClick={() => {
              setShowAdd((v) => !v)
              setEditing(null)
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <Plus size={15} />
            New transaction
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Total spent" value={formatCurrency(kpis.totalSpent)} hint="Cash buys" />
        <Kpi label="Total proceeds" value={formatCurrency(kpis.totalProceeds)} hint="Cash sells" />
        <Kpi
          label="Net cash flow"
          value={formatSignedCurrency(kpis.netCashFlow)}
          hint="Proceeds − spent"
          tone={kpis.netCashFlow >= 0 ? "pos" : "neg"}
        />
        <Kpi label="Transactions" value={String(kpis.transactionCount)} hint="In this filtered view" />
      </div>

      <div className="border border-border rounded-lg bg-card p-3 sm:p-4 space-y-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <label className="relative flex-1 min-w-0">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={filters.query}
              onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
              placeholder="Search product, set, portfolio, or notes"
              className="w-full pl-8 pr-3 py-2 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <div className="flex gap-1.5 flex-wrap">
            {TYPE_FILTERS.map((option) => (
              <FilterChip
                key={option.id}
                active={filters.type === option.id}
                onClick={() => setFilters((prev) => ({ ...prev, type: option.id }))}
              >
                {option.label}
              </FilterChip>
            ))}
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {SOURCE_FILTERS.map((option) => (
              <FilterChip
                key={option.id}
                active={filters.source === option.id}
                onClick={() => setFilters((prev) => ({ ...prev, source: option.id }))}
              >
                {option.label}
              </FilterChip>
            ))}
          </div>
        </div>
      </div>

      {showAdd && (
        <AddTransactionForm
          portfolios={portfolios}
          defaultPortfolioId={scope === "all" ? portfolios[0]?.id ?? "" : scope}
          today={today}
          searchProducts={searchProducts}
          onCancel={() => setShowAdd(false)}
          onSubmit={async (draft) => {
            await onAdd(draft)
            setShowAdd(false)
          }}
        />
      )}

      {editing && canEdit && onEdit && (
        <EditTransactionForm
          tx={editing}
          onCancel={() => setEditing(null)}
          onSubmit={async (patch) => {
            await onEdit(editing.id, patch)
            setEditing(null)
          }}
        />
      )}

      {(error || actionError) && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error ?? actionError}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 rounded-lg border border-border bg-muted animate-pulse" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-border rounded-lg">
          <ArrowLeftRight size={36} className="text-muted-foreground mb-3" />
          <p className="font-medium">No transactions match this view</p>
          <p className="text-sm text-muted-foreground mt-1">
            Record a buy or sell, or clear the filters to see the full ledger.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden md:block border border-border rounded-lg bg-card overflow-x-auto">
            <table className="w-full text-sm min-w-[980px]">
              <thead>
                <tr className="border-b border-border bg-muted/20 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="text-left px-3 py-2 font-medium">Product</th>
                  <th className="text-left px-3 py-2 font-medium">Portfolio</th>
                  <th className="text-left px-3 py-2 font-medium">Type</th>
                  <th className="text-right px-3 py-2 font-medium">Qty</th>
                  <th className="text-right px-3 py-2 font-medium">Unit</th>
                  <th className="text-right px-3 py-2 font-medium">Total</th>
                  <th className="text-left px-3 py-2 font-medium">Date</th>
                  <th className="text-left px-3 py-2 font-medium">Source</th>
                  <th className="text-left px-3 py-2 font-medium">Notes</th>
                  <th className="px-3 py-2 w-20" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((tx) => (
                  <tr key={tx.id} className="hover:bg-accent/20 transition-colors align-top">
                    <td className="px-3 py-3">
                      <ProductCell tx={tx} href={productHref?.(tx.product_id)} />
                      <TradeDetails tx={tx} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">{tx.portfolio?.name ?? "—"}</td>
                    <td className="px-3 py-3">
                      <TypeBadge type={tx.type} />
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{tx.quantity}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(Number(tx.price))}</td>
                    <td className="px-3 py-3 text-right tabular-nums font-medium">
                      {formatCurrency(transactionTotal(tx))}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">{formatLedgerDate(tx.transaction_date)}</td>
                    <td className="px-3 py-3">
                      <SourceBadge source={transactionSource(tx)} />
                    </td>
                    <td className="px-3 py-3 max-w-[220px]">
                      <span className="text-xs text-muted-foreground line-clamp-2">{tx.notes ?? "—"}</span>
                    </td>
                    <td className="px-3 py-3">
                      <RowActions
                        canEdit={canEdit && Boolean(onEdit)}
                        busy={busyId === tx.id}
                        onEdit={() => {
                          setEditing(tx)
                          setShowAdd(false)
                        }}
                        onDelete={() => void handleDelete(tx)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden space-y-2">
            {visible.map((tx) => (
              <article key={tx.id} className="border border-border rounded-lg bg-card p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <ProductCell tx={tx} href={productHref?.(tx.product_id)} />
                  <TypeBadge type={tx.type} />
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{tx.portfolio?.name ?? "—"}</span>
                  <span>{formatLedgerDate(tx.transaction_date)}</span>
                  <SourceBadge source={transactionSource(tx)} />
                </div>
                <div className="flex items-end justify-between gap-3">
                  <p className="text-sm tabular-nums">
                    {tx.quantity} × {formatCurrency(Number(tx.price))}
                  </p>
                  <p className="text-sm font-semibold tabular-nums">{formatCurrency(transactionTotal(tx))}</p>
                </div>
                <TradeDetails tx={tx} />
                {tx.notes && <p className="text-xs text-muted-foreground">{tx.notes}</p>}
                <RowActions
                  canEdit={canEdit && Boolean(onEdit)}
                  busy={busyId === tx.id}
                  onEdit={() => {
                    setEditing(tx)
                    setShowAdd(false)
                  }}
                  onDelete={() => void handleDelete(tx)}
                />
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: string
  hint: string
  tone?: "pos" | "neg"
}) {
  const color = tone === "pos" ? "text-emerald-500" : tone === "neg" ? "text-red-500" : ""
  return (
    <div className="border border-border rounded-lg bg-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("text-xl sm:text-2xl font-bold mt-1 tabular-nums", color)}>{value}</p>
      <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>
    </div>
  )
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors border",
        active
          ? "bg-primary text-primary-foreground border-transparent"
          : "text-muted-foreground border-border hover:text-foreground hover:bg-accent/50"
      )}
    >
      {children}
    </button>
  )
}

function TypeBadge({ type }: { type: LedgerTransaction["type"] }) {
  const acquisition = type === "buy" || type === "trade_in"
  return (
    <span
      className={cn(
        "px-2 py-0.5 rounded-md text-[11px] font-semibold uppercase tracking-wide",
        acquisition ? "bg-emerald-500/15 text-emerald-500" : "bg-red-500/15 text-red-500"
      )}
    >
      {typeLabel(type)}
    </span>
  )
}

function SourceBadge({ source }: { source: string }) {
  return (
    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium uppercase tracking-wide bg-muted text-muted-foreground">
      {source}
    </span>
  )
}

function ProductCell({ tx, href }: { tx: LedgerTransaction; href?: string }) {
  const name = tx.product?.name ?? tx.product_id
  const setName = tx.product?.set_name
  const body = (
    <>
      <p className="font-medium leading-tight">{name}</p>
      {setName && <p className="text-xs text-muted-foreground">{setName}</p>}
    </>
  )
  if (!href) return <div className="min-w-0">{body}</div>
  return (
    <Link href={href} className="min-w-0 hover:underline underline-offset-2">
      {body}
    </Link>
  )
}

function TradeDetails({ tx }: { tx: LedgerTransaction }) {
  if (!isTradeType(tx.type) && !tx.trade_group_id) return null
  const summary = tradeValuationSummary(tx)
  if (!summary) return null
  return <p className="text-[11px] text-muted-foreground mt-1">{summary}</p>
}

function RowActions({
  canEdit,
  busy,
  onEdit,
  onDelete,
}: {
  canEdit: boolean
  busy: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="flex items-center justify-end gap-1">
      {canEdit && (
        <button
          type="button"
          onClick={onEdit}
          disabled={busy}
          className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-50"
          title="Edit transaction"
        >
          <Pencil size={14} />
        </button>
      )}
      <button
        type="button"
        onClick={onDelete}
        disabled={busy}
        className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
        title="Delete transaction"
      >
        <Trash2 size={14} />
      </button>
    </div>
  )
}

function AddTransactionForm({
  portfolios,
  defaultPortfolioId,
  today,
  searchProducts,
  onCancel,
  onSubmit,
}: {
  portfolios: PortfolioOption[]
  defaultPortfolioId: string
  today: string
  searchProducts: (query: string) => Promise<ProductChoice[]>
  onCancel: () => void
  onSubmit: (draft: TransactionDraft) => Promise<void>
}) {
  const [portfolioId, setPortfolioId] = useState(defaultPortfolioId)
  const [type, setType] = useState<"buy" | "sell">("buy")
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<ProductChoice[]>([])
  const [product, setProduct] = useState<ProductChoice | null>(null)
  const [searching, setSearching] = useState(false)
  const [quantity, setQuantity] = useState("1")
  const [price, setPrice] = useState("")
  const [date, setDate] = useState(today)
  const [notes, setNotes] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  async function runSearch() {
    if (!query.trim()) return
    setSearching(true)
    setError("")
    try {
      const hits = await searchProducts(query.trim())
      setResults(hits)
      if (hits.length === 0) setError("No cached products matched. Search the catalog from Search, then try again.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Product search failed")
    } finally {
      setSearching(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!product || !portfolioId) {
      setError("Pick a portfolio and a product.")
      return
    }
    const qty = Number.parseInt(quantity, 10)
    const unit = Number.parseFloat(price)
    if (!Number.isFinite(qty) || qty < 1) {
      setError("Quantity must be a positive integer.")
      return
    }
    if (!price.trim() || !Number.isFinite(unit) || unit < 0) {
      setError("Enter a valid unit price.")
      return
    }
    setSaving(true)
    setError("")
    try {
      await onSubmit({
        portfolioId,
        productId: product.id,
        type,
        quantity: qty,
        price: unit,
        date,
        notes: notes.trim() || null,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record transaction")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="border border-border rounded-lg p-4 sm:p-5 bg-card space-y-3">
      <h2 className="font-semibold text-sm">Record a transaction</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          Portfolio
          <select
            value={portfolioId}
            onChange={(e) => setPortfolioId(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
          >
            {portfolios.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2 items-end">
          <button
            type="button"
            onClick={() => setType("buy")}
            className={cn(
              "flex-1 py-2 rounded-md text-sm font-medium",
              type === "buy" ? "bg-emerald-500 text-white" : "border border-border hover:bg-accent"
            )}
          >
            Buy
          </button>
          <button
            type="button"
            onClick={() => setType("sell")}
            className={cn(
              "flex-1 py-2 rounded-md text-sm font-medium",
              type === "sell" ? "bg-red-500 text-white" : "border border-border hover:bg-accent"
            )}
          >
            Sell
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Product</p>
        {product ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
            <div>
              <p className="text-sm font-medium">{product.name}</p>
              <p className="text-xs text-muted-foreground">{product.set_name}</p>
            </div>
            <button
              type="button"
              onClick={() => setProduct(null)}
              className="text-xs underline underline-offset-2 text-muted-foreground"
            >
              Change
            </button>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    void runSearch()
                  }
                }}
                placeholder="Search cached products"
                className="flex-1 px-3 py-2 rounded-md border border-input bg-background text-sm"
              />
              <button
                type="button"
                onClick={() => void runSearch()}
                disabled={searching || !query.trim()}
                className="px-3 py-2 rounded-md border border-border text-sm font-medium hover:bg-accent disabled:opacity-50"
              >
                {searching ? "Searching…" : "Find"}
              </button>
            </div>
            {results.length > 0 && (
              <ul className="border border-border rounded-md divide-y divide-border max-h-48 overflow-auto">
                {results.map((hit) => (
                  <li key={hit.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setProduct(hit)
                        if (!price && hit.current_price != null) setPrice(hit.current_price.toFixed(2))
                        setResults([])
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-accent/40"
                    >
                      <p className="text-sm font-medium">{hit.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {hit.set_name}
                        {hit.current_price != null ? ` · ${formatCurrency(hit.current_price)}` : ""}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          Quantity
          <input
            type="number"
            min="1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          Price/unit ($)
          <input
            type="number"
            step="0.01"
            min="0"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          Date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
          />
        </label>
      </div>
      <label className="text-xs font-medium text-muted-foreground space-y-1 block">
        Notes (optional)
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. sold locally"
          className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
        />
      </label>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving || !product}
          className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Saving…" : `Record ${type}`}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-md border border-border text-sm font-medium hover:bg-accent"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

function EditTransactionForm({
  tx,
  onCancel,
  onSubmit,
}: {
  tx: LedgerTransaction
  onCancel: () => void
  onSubmit: (patch: TransactionPatch) => Promise<void>
}) {
  const [quantity, setQuantity] = useState(String(tx.quantity))
  const [price, setPrice] = useState(String(Number(tx.price)))
  const [date, setDate] = useState(tx.transaction_date.slice(0, 10))
  const [notes, setNotes] = useState(tx.notes ?? "")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const qty = Number.parseInt(quantity, 10)
    const unit = Number.parseFloat(price)
    if (!Number.isFinite(qty) || qty < 1) {
      setError("Quantity must be a positive integer.")
      return
    }
    if (!Number.isFinite(unit) || unit < 0) {
      setError("Enter a valid unit price.")
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError("Use date format YYYY-MM-DD.")
      return
    }
    setSaving(true)
    setError("")
    try {
      await onSubmit({
        quantity: qty,
        price: unit,
        transaction_date: date,
        notes: notes.trim() || null,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="border border-border rounded-lg p-4 sm:p-5 bg-card space-y-3">
      <div>
        <h2 className="font-semibold text-sm">Edit transaction</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          {typeLabel(tx.type)} · {tx.product?.name ?? tx.product_id}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          Quantity
          <input
            type="number"
            min="1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          Price/unit ($)
          <input
            type="number"
            step="0.01"
            min="0"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          Date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
          />
        </label>
      </div>
      <label className="text-xs font-medium text-muted-foreground space-y-1 block">
        Notes
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm text-foreground"
        />
      </label>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-md border border-border text-sm font-medium hover:bg-accent"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

function formatLedgerDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number)
  if (!y || !m || !d) return value
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}
