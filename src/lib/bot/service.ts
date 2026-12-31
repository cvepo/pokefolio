import { refreshAnalyticsAfterMutation } from "@/lib/analytics/refresh"
import { backfillPriceHistory } from "@/lib/backfill"
import { computeHoldings, isAcquisition, timelineGoesNegative } from "@/lib/holdings"
import { rebuildPortfolioSnapshots } from "@/lib/rebuild-portfolio-snapshots"
import { buildPriceIndex, fetchAllPriceSnapshots, priceOnOrBefore } from "@/lib/price-lookup"
import type { HoldingMeta, Portfolio, Product, Transaction } from "@/lib/supabase"
import { supabase } from "@/lib/supabase-server"
import { enrichLedgerTrades, loadTradeGroups } from "@/lib/transactions/enrich"
import {
  computeTradeEdge,
  isCashParseError,
  parseTradeCash,
  pickMarketPriceForTradeDate,
  summarizeTradeEdges,
  type TradeCash,
  type TradeEdge,
} from "@/lib/transactions/trade-edge"
import { writeBotAudit } from "./audit"
import { searchJustTcgAndCache } from "./justtcg"
import {
  findIdempotentReplay,
  isError,
  parseNonNegativeNumber,
  parsePositiveInt,
  previewBuySell,
  previewTrade,
  resolveTradeLegValuation,
  todayIsoDate,
  type ResolvedTradeLeg,
  type TradeLegInput,
} from "./plan"
import { matchCachedProducts, type ProductCandidate } from "./products"

export class BotServiceError extends Error {
  status: number
  details?: unknown
  constructor(message: string, status = 400, details?: unknown) {
    super(message)
    this.status = status
    this.details = details
  }
}

type ActorRef = { keyId: string | null }

type HoldingFilters = {
  status?: "held" | "sold" | "all"
  incoming?: boolean
  personal_collection?: boolean
  listed_for_sale?: boolean
}

async function loadPortfolios(): Promise<Portfolio[]> {
  const { data, error } = await supabase.from("portfolios").select("*").order("created_at")
  if (error) throw new BotServiceError(error.message, 500)
  return (data ?? []) as Portfolio[]
}

export async function resolvePortfolioId(portfolioId?: string | null): Promise<string> {
  if (portfolioId) {
    const { data, error } = await supabase
      .from("portfolios")
      .select("id")
      .eq("id", portfolioId)
      .maybeSingle()
    if (error) throw new BotServiceError(error.message, 500)
    if (!data) throw new BotServiceError("Portfolio not found", 404)
    return portfolioId
  }
  const portfolios = await loadPortfolios()
  if (portfolios.length === 1) return portfolios[0].id
  if (portfolios.length === 0) throw new BotServiceError("No portfolios exist", 404)
  throw new BotServiceError("portfolio_id is required when more than one portfolio exists", 400, {
    portfolios: portfolios.map((portfolio) => ({ id: portfolio.id, name: portfolio.name })),
  })
}

async function loadCachedProducts(): Promise<Product[]> {
  const { data, error } = await supabase.from("products").select("*")
  if (error) throw new BotServiceError(error.message, 500)
  return (data ?? []) as Product[]
}

async function loadProductById(productId: string): Promise<Product> {
  const { data, error } = await supabase.from("products").select("*").eq("id", productId).maybeSingle()
  if (error) throw new BotServiceError(error.message, 500)
  if (!data) throw new BotServiceError(`Product not found: ${productId}`, 404)
  return data as Product
}

export async function resolveProduct(input: {
  product_id?: string | null
  query?: string | null
  live?: boolean
}): Promise<Product> {
  if (input.product_id) return loadProductById(input.product_id)
  const query = input.query?.trim()
  if (!query) throw new BotServiceError("product_id or query is required")

  const cached = matchCachedProducts(await loadCachedProducts(), query)
  if (cached.status === "matched") return loadProductById(cached.product.id)
  if (cached.status === "ambiguous") {
    throw new BotServiceError("Multiple products match that query", 409, {
      candidates: cached.candidates,
    })
  }

  if (!input.live) {
    throw new BotServiceError(
      "No cached product matched. Pass live: true to search JustTCG, or supply product_id.",
      404
    )
  }

  const liveHits = await searchJustTcgAndCache(query)
  const liveMatch = matchCachedProducts(liveHits, query)
  if (liveMatch.status === "matched") return loadProductById(liveMatch.product.id)
  if (liveMatch.status === "ambiguous") {
    throw new BotServiceError("Multiple products match that query", 409, {
      candidates: liveMatch.candidates,
    })
  }
  throw new BotServiceError("No product matched that query", 404)
}

export async function searchProducts(input: {
  query: string
  live?: boolean
}): Promise<{ source: "cache" | "justtcg"; match: ReturnType<typeof matchCachedProducts> }> {
  const query = input.query.trim()
  if (!query) throw new BotServiceError("query is required")
  const cached = matchCachedProducts(await loadCachedProducts(), query)
  if (cached.status !== "none" || !input.live) {
    return { source: "cache", match: cached }
  }
  const liveHits = await searchJustTcgAndCache(query)
  return { source: "justtcg", match: matchCachedProducts(liveHits, query) }
}

async function loadTransactions(portfolioId: string, productId?: string): Promise<Transaction[]> {
  let query = supabase
    .from("transactions")
    .select("*, product:products(*)")
    .eq("portfolio_id", portfolioId)
    .order("transaction_date", { ascending: true })
    .order("created_at", { ascending: true })
  if (productId) query = query.eq("product_id", productId)
  const { data, error } = await query
  if (error) throw new BotServiceError(error.message, 500)
  return (data ?? []) as Transaction[]
}

async function loadHoldingMeta(portfolioId: string): Promise<Map<string, HoldingMeta>> {
  const { data, error } = await supabase.from("holding_meta").select("*").eq("portfolio_id", portfolioId)
  if (error) throw new BotServiceError(error.message, 500)
  return new Map(((data ?? []) as HoldingMeta[]).map((row) => [row.product_id, row]))
}

function defaultMeta(portfolioId: string, productId: string): HoldingMeta {
  return {
    portfolio_id: portfolioId,
    product_id: productId,
    incoming_qty: 0,
    personal_collection: false,
    listed_for_sale: false,
    notes: null,
    updated_at: new Date(0).toISOString(),
  }
}

async function afterMutation(portfolioId: string, transactionId?: string) {
  await rebuildPortfolioSnapshots([portfolioId])
  await refreshAnalyticsAfterMutation(portfolioId, transactionId ? { transactionId } : undefined)
}

export async function getPortfolio(portfolioId?: string | null) {
  const portfolios = await loadPortfolios()
  const id = portfolioId ? await resolvePortfolioId(portfolioId) : null
  const scoped = id ? portfolios.filter((portfolio) => portfolio.id === id) : portfolios

  const summaries = []
  for (const portfolio of scoped) {
    const txs = await loadTransactions(portfolio.id)
    const meta = await loadHoldingMeta(portfolio.id)
    const byProduct = groupByProduct(txs)
    let marketValue = 0
    let costBasis = 0
    let unitCount = 0
    let incomingQty = 0
    let positionCount = 0
    for (const [productId, group] of byProduct) {
      const holdings = computeHoldings(group.txs)
      const rowMeta = meta.get(productId) ?? defaultMeta(portfolio.id, productId)
      incomingQty += rowMeta.incoming_qty
      if (holdings.netQty <= 0) continue
      positionCount += 1
      unitCount += holdings.netQty
      costBasis += holdings.costBasisRemaining
      const price =
        group.product?.current_price == null
          ? holdings.avgCostRemaining
          : Number(group.product.current_price)
      marketValue += holdings.netQty * price
    }
    summaries.push({
      portfolio,
      position_count: positionCount,
      unit_count: unitCount,
      incoming_qty: incomingQty,
      cost_basis: roundMoney(costBasis),
      market_value: roundMoney(marketValue),
    })
  }

  return { portfolios: summaries }
}

export async function listHoldings(portfolioId: string | null | undefined, filters: HoldingFilters = {}) {
  const id = await resolvePortfolioId(portfolioId)
  const txs = await loadTransactions(id)
  const meta = await loadHoldingMeta(id)
  const byProduct = groupByProduct(txs)
  const productIds = new Set([...byProduct.keys(), ...meta.keys()])
  const holdings = []

  for (const productId of productIds) {
    const group = byProduct.get(productId)
    const computed = computeHoldings(group?.txs ?? [])
    const rowMeta = meta.get(productId) ?? defaultMeta(id, productId)
    const held = computed.netQty > 0
    const status = held ? "held" : "sold"
    if (filters.status && filters.status !== "all" && filters.status !== status) continue
    if (filters.incoming === true && rowMeta.incoming_qty <= 0) continue
    if (filters.incoming === false && rowMeta.incoming_qty > 0) continue
    if (
      filters.personal_collection !== undefined &&
      rowMeta.personal_collection !== filters.personal_collection
    ) {
      continue
    }
    if (filters.listed_for_sale !== undefined && rowMeta.listed_for_sale !== filters.listed_for_sale) {
      continue
    }
    if (!held && rowMeta.incoming_qty <= 0 && filters.status !== "all" && filters.status !== "sold") {
      continue
    }

    const product = group?.product ?? (await loadProductById(productId).catch(() => null))
    holdings.push({
      product_id: productId,
      product,
      quantity: computed.netQty,
      in_hand_qty: Math.max(0, computed.netQty - rowMeta.incoming_qty),
      incoming_qty: rowMeta.incoming_qty,
      avg_cost: computed.avgCostRemaining,
      cost_basis: computed.costBasisRemaining,
      realized_pnl: computed.realizedPnL,
      current_price: product?.current_price == null ? null : Number(product.current_price),
      personal_collection: rowMeta.personal_collection,
      listed_for_sale: rowMeta.listed_for_sale,
      notes: rowMeta.notes,
      status,
    })
  }

  return { portfolio_id: id, holdings }
}

export async function listTransactions(input: {
  portfolio_id?: string | null
  product_id?: string | null
  query?: string | null
  live?: boolean
}) {
  const portfolioId = await resolvePortfolioId(input.portfolio_id)
  let productId = input.product_id ?? undefined
  if (!productId && input.query) {
    productId = (await resolveProduct({ query: input.query, live: input.live })).id
  }
  const transactions = await enrichLedgerTrades(
    supabase,
    await loadTransactions(portfolioId, productId)
  )
  return { portfolio_id: portfolioId, transactions }
}

export async function logTransaction(
  actor: ActorRef,
  input: Record<string, unknown>
) {
  const dryRun = Boolean(input.dry_run)
  const type = input.type
  if (type !== "buy" && type !== "sell") {
    throw new BotServiceError("type must be 'buy' or 'sell'")
  }
  const quantity = parsePositiveInt(input.quantity, "quantity")
  if (isError(quantity)) throw new BotServiceError(quantity.error)
  const price = parseNonNegativeNumber(input.price, "price")
  if (isError(price)) throw new BotServiceError(price.error)
  const transactionDate =
    typeof input.transaction_date === "string" && input.transaction_date
      ? input.transaction_date
      : todayIsoDate()
  const portfolioId = await resolvePortfolioId(
    typeof input.portfolio_id === "string" ? input.portfolio_id : null
  )
  const product = await resolveProduct({
    product_id: typeof input.product_id === "string" ? input.product_id : null,
    query: typeof input.query === "string" ? input.query : null,
    live: Boolean(input.live),
  })
  const idempotencyKey =
    typeof input.idempotency_key === "string" && input.idempotency_key
      ? input.idempotency_key
      : null
  const source = input.source === "import" ? "import" : "bot"
  const notes = typeof input.notes === "string" ? input.notes : null

  const portfolioTxs = await loadTransactions(portfolioId)
  const replay = findIdempotentReplay(portfolioTxs, idempotencyKey)
  if (replay) {
    const result = { dry_run: dryRun, idempotent_replay: true, transactions: replay }
    if (!dryRun) {
      await writeBotAudit({ keyId: actor.keyId, action: "log_transaction", payload: input, result })
    }
    return result
  }

  const existing = portfolioTxs.filter((tx) => tx.product_id === product.id)
  const preview = previewBuySell({
    existing,
    product,
    portfolioId,
    type,
    quantity,
    price,
    transactionDate,
    notes,
    source,
    idempotencyKey,
    dryRun,
  })
  if (isError(preview)) throw new BotServiceError(preview.error)

  if (dryRun) return preview

  const { data, error } = await supabase
    .from("transactions")
    .insert(preview.transaction)
    .select("*, product:products(*)")
    .single()
  if (error) {
    if (error.code === "23505" && idempotencyKey) {
      const again = findIdempotentReplay(await loadTransactions(portfolioId), idempotencyKey)
      if (again) return { dry_run: false, idempotent_replay: true, transactions: again }
    }
    throw new BotServiceError(error.message, 500)
  }

  if (type === "buy" && product.variant_id) {
    await backfillPriceHistory(product.id, product.variant_id)
  }
  await afterMutation(portfolioId, data.id)

  const result = { dry_run: false, idempotent_replay: false, transaction: data, preview }
  await writeBotAudit({ keyId: actor.keyId, action: "log_transaction", payload: input, result })
  return result
}

async function resolveTradeLegs(
  legs: unknown,
  fallbackValuation: unknown,
  live: boolean,
  transactionDate: string
): Promise<ResolvedTradeLeg[]> {
  if (legs == null) return []
  if (!Array.isArray(legs)) throw new BotServiceError("trade legs must be an array")

  const pending: Array<{ raw: TradeLegInput; quantity: number; product: Product }> = []
  for (const raw of legs as TradeLegInput[]) {
    const quantity = parsePositiveInt(raw.quantity, "quantity")
    if (isError(quantity)) throw new BotServiceError(quantity.error)
    const product = await resolveProduct({
      product_id: raw.product_id ?? null,
      query: raw.query ?? null,
      live,
    })
    pending.push({ raw, quantity, product })
  }

  const snapshots = await fetchAllPriceSnapshots(
    supabase,
    [...new Set(pending.map((leg) => leg.product.id))]
  )
  const index = buildPriceIndex(snapshots)
  const today = todayIsoDate()

  const resolved: ResolvedTradeLeg[] = []
  for (const leg of pending) {
    const snapshot = priceOnOrBefore(index, leg.product.id, transactionDate)
    const current = leg.product.current_price == null ? null : Number(leg.product.current_price)
    const market = pickMarketPriceForTradeDate({
      tradeDate: transactionDate,
      today,
      snapshot,
      current,
    })
    const valuation = resolveTradeLegValuation(
      leg.raw.valuation,
      fallbackValuation,
      leg.quantity,
      leg.product,
      market
    )
    if (isError(valuation)) throw new BotServiceError(valuation.error)
    resolved.push({
      product: leg.product,
      quantity: leg.quantity,
      valuation,
      notes: leg.raw.notes ?? null,
    })
  }
  return resolved
}

function parseCashInput(input: Record<string, unknown>): TradeCash {
  const parsed = parseTradeCash({ cash_in: input.cash_in, cash_out: input.cash_out })
  if (isCashParseError(parsed)) throw new BotServiceError(parsed.error)
  return parsed
}

async function upsertTradeGroup(row: {
  id: string
  portfolio_id: string
  transaction_date: string
  cash_in: number
  cash_out: number
  notes: string | null
}) {
  const { error } = await supabase.from("trade_groups").upsert(row, { onConflict: "id" })
  if (error) {
    throw new BotServiceError(
      `Could not save trade cash. Run supabase/migrations/011_trade_edge.sql, then retry. (${error.message})`,
      500
    )
  }
}

async function tradeReportFromRows(
  tradeGroupId: string,
  rows: Transaction[],
  cash?: TradeCash
): Promise<{
  trade_group_id: string
  cash_in: number
  cash_out: number
  edge: TradeEdge
  transactions: Transaction[]
}> {
  const enriched = await enrichLedgerTrades(supabase, rows)
  const groups = await loadTradeGroups(supabase, [tradeGroupId])
  const group = groups.get(tradeGroupId)
  const resolvedCash = cash ?? {
    cash_in: Number(group?.cash_in ?? enriched[0]?.trade_cash_in ?? 0),
    cash_out: Number(group?.cash_out ?? enriched[0]?.trade_cash_out ?? 0),
  }
  return {
    trade_group_id: tradeGroupId,
    cash_in: resolvedCash.cash_in,
    cash_out: resolvedCash.cash_out,
    edge: computeTradeEdge(enriched, resolvedCash),
    transactions: enriched,
  }
}

export async function logTrade(actor: ActorRef, input: Record<string, unknown>) {
  const dryRun = Boolean(input.dry_run)
  const live = Boolean(input.live)
  const portfolioId = await resolvePortfolioId(
    typeof input.portfolio_id === "string" ? input.portfolio_id : null
  )
  const transactionDate =
    typeof input.transaction_date === "string" && input.transaction_date
      ? input.transaction_date
      : todayIsoDate()
  const notes = typeof input.notes === "string" ? input.notes : null
  const idempotencyKey =
    typeof input.idempotency_key === "string" && input.idempotency_key
      ? input.idempotency_key
      : null
  const source = input.source === "import" ? "import" : "bot"

  const portfolioTxs = await loadTransactions(portfolioId)
  const cash = parseCashInput(input)
  const replay = findIdempotentReplay(portfolioTxs, idempotencyKey)
  if (replay) {
    const report = replay[0]?.trade_group_id
      ? await tradeReportFromRows(replay[0].trade_group_id, replay)
      : null
    const result = {
      dry_run: dryRun,
      idempotent_replay: true,
      transactions: report?.transactions ?? replay,
      ...(report ?? {}),
    }
    if (!dryRun) {
      await writeBotAudit({ keyId: actor.keyId, action: "log_trade", payload: input, result })
    }
    return result
  }

  const outgoing = await resolveTradeLegs(input.out ?? input.trade_out, input.valuation, live, transactionDate)
  const incoming = await resolveTradeLegs(input.in ?? input.trade_in, input.valuation, live, transactionDate)

  const preview = previewTrade({
    portfolioId,
    transactionDate,
    notes,
    source,
    idempotencyKey,
    dryRun,
    tradeGroupId: crypto.randomUUID(),
    cash,
    outgoing: outgoing.map((leg) => ({
      ...leg,
      existing: portfolioTxs.filter((tx) => tx.product_id === leg.product.id),
    })),
    incoming: incoming.map((leg) => ({
      ...leg,
      existing: portfolioTxs.filter((tx) => tx.product_id === leg.product.id),
    })),
  })
  if (isError(preview)) throw new BotServiceError(preview.error)
  if (dryRun) return preview

  await upsertTradeGroup({
    id: preview.trade_group_id,
    portfolio_id: portfolioId,
    transaction_date: transactionDate,
    cash_in: cash.cash_in,
    cash_out: cash.cash_out,
    notes,
  })

  const rows = [...preview.out, ...preview.in].map((leg) => leg.transaction)
  const { data, error } = await supabase.from("transactions").insert(rows).select("*, product:products(*)")
  if (error) {
    await supabase.from("trade_groups").delete().eq("id", preview.trade_group_id)
    if (error.code === "23505" && idempotencyKey) {
      const again = findIdempotentReplay(await loadTransactions(portfolioId), idempotencyKey)
      if (again) {
        const report = again[0]?.trade_group_id
          ? await tradeReportFromRows(again[0].trade_group_id, again)
          : null
        return { dry_run: false, idempotent_replay: true, transactions: report?.transactions ?? again, ...(report ?? {}) }
      }
    }
    throw new BotServiceError(error.message, 500)
  }

  for (const leg of incoming) {
    if (leg.product.variant_id) {
      await backfillPriceHistory(leg.product.id, leg.product.variant_id)
    }
  }
  await afterMutation(portfolioId, data?.[0]?.id)

  const result = {
    dry_run: false,
    idempotent_replay: false,
    trade_group_id: preview.trade_group_id,
    cash_in: cash.cash_in,
    cash_out: cash.cash_out,
    edge: preview.edge,
    transactions: data,
    preview,
  }
  await writeBotAudit({ keyId: actor.keyId, action: "log_trade", payload: input, result })
  return result
}

export async function listTrades(input: {
  portfolio_id?: string | null
  trade_group_id?: string | null
}) {
  const portfolioId = await resolvePortfolioId(input.portfolio_id)
  const transactions = await enrichLedgerTrades(supabase, await loadTransactions(portfolioId))
  const tradeRows = transactions.filter((tx) => tx.trade_group_id)
  const groupIds = [
    ...new Set(
      tradeRows
        .map((tx) => tx.trade_group_id)
        .filter((id): id is string => Boolean(id))
        .filter((id) => !input.trade_group_id || id === input.trade_group_id)
    ),
  ]
  if (input.trade_group_id && groupIds.length === 0) {
    throw new BotServiceError("Trade not found", 404)
  }

  const groups = await loadTradeGroups(supabase, groupIds)
  const trades = groupIds.map((id) => {
    const legs = tradeRows.filter((tx) => tx.trade_group_id === id)
    const group = groups.get(id)
    const cash = {
      cash_in: Number(group?.cash_in ?? legs[0]?.trade_cash_in ?? 0),
      cash_out: Number(group?.cash_out ?? legs[0]?.trade_cash_out ?? 0),
    }
    const first = legs[0]
    return {
      trade_group_id: id,
      portfolio_id: first?.portfolio_id ?? portfolioId,
      transaction_date: group?.transaction_date ?? first?.transaction_date ?? null,
      notes: group?.notes ?? first?.notes ?? null,
      cash_in: cash.cash_in,
      cash_out: cash.cash_out,
      edge: computeTradeEdge(legs, cash),
      transactions: legs,
    }
  })

  trades.sort((a, b) => String(b.transaction_date ?? "").localeCompare(String(a.transaction_date ?? "")))

  return {
    portfolio_id: portfolioId,
    trades,
    summary: summarizeTradeEdges(trades.map((trade) => trade.edge)),
  }
}

export async function updateTradeCash(
  actor: ActorRef,
  tradeGroupId: string,
  input: Record<string, unknown>
) {
  const dryRun = Boolean(input.dry_run)
  const { data: legs, error } = await supabase
    .from("transactions")
    .select("*, product:products(*)")
    .eq("trade_group_id", tradeGroupId)
  if (error) throw new BotServiceError(error.message, 500)
  if (!legs?.length) throw new BotServiceError("Trade not found", 404)

  const existingGroups = await loadTradeGroups(supabase, [tradeGroupId])
  const existing = existingGroups.get(tradeGroupId)
  const cash = parseTradeCash({
    cash_in: input.cash_in === undefined ? existing?.cash_in ?? 0 : input.cash_in,
    cash_out: input.cash_out === undefined ? existing?.cash_out ?? 0 : input.cash_out,
  })
  if (isCashParseError(cash)) throw new BotServiceError(cash.error)

  const first = legs[0] as Transaction
  const preview = await tradeReportFromRows(tradeGroupId, legs as Transaction[], cash)
  const resultPreview = { dry_run: dryRun, ...preview }
  if (dryRun) return resultPreview

  await upsertTradeGroup({
    id: tradeGroupId,
    portfolio_id: first.portfolio_id,
    transaction_date: first.transaction_date,
    cash_in: cash.cash_in,
    cash_out: cash.cash_out,
    notes: existing?.notes ?? first.notes,
  })

  const result = { dry_run: false, ...(await tradeReportFromRows(tradeGroupId, legs as Transaction[], cash)) }
  await writeBotAudit({
    keyId: actor.keyId,
    action: "update_trade_cash",
    payload: { trade_group_id: tradeGroupId, ...input },
    result,
  })
  return result
}

export async function updateTransaction(actor: ActorRef, id: string, input: Record<string, unknown>) {
  const dryRun = Boolean(input.dry_run)
  const { data: existing, error: existErr } = await supabase
    .from("transactions")
    .select("*")
    .eq("id", id)
    .maybeSingle()
  if (existErr) throw new BotServiceError(existErr.message, 500)
  if (!existing) throw new BotServiceError("Transaction not found", 404)

  const patch: Partial<Transaction> = {}
  if (input.quantity !== undefined) {
    const quantity = parsePositiveInt(input.quantity, "quantity")
    if (isError(quantity)) throw new BotServiceError(quantity.error)
    patch.quantity = quantity
  }
  if (input.price !== undefined) {
    const price = parseNonNegativeNumber(input.price, "price")
    if (isError(price)) throw new BotServiceError(price.error)
    patch.price = price
  }
  if (typeof input.transaction_date === "string") patch.transaction_date = input.transaction_date
  if (input.notes !== undefined) patch.notes = typeof input.notes === "string" ? input.notes : null

  const siblings = await loadTransactions(existing.portfolio_id, existing.product_id)
  const simulated = siblings.map((tx) => (tx.id === id ? { ...tx, ...patch } : tx))
  if (timelineGoesNegative(simulated)) {
    throw new BotServiceError("Edit would cause net holdings to drop below 0 at some point in the timeline.")
  }

  const preview = {
    dry_run: dryRun,
    transaction: { ...existing, ...patch },
    resulting_holding: computeHoldings(simulated),
  }
  if (dryRun) return preview

  const { data, error } = await supabase
    .from("transactions")
    .update(patch)
    .eq("id", id)
    .select("*, product:products(*)")
    .single()
  if (error) throw new BotServiceError(error.message, 500)
  await afterMutation(existing.portfolio_id, id)
  const result = { dry_run: false, transaction: data, preview }
  await writeBotAudit({ keyId: actor.keyId, action: "update_transaction", payload: { id, ...input }, result })
  return result
}

export async function setHoldingMeta(actor: ActorRef, input: Record<string, unknown>) {
  const dryRun = Boolean(input.dry_run)
  const portfolioId = await resolvePortfolioId(
    typeof input.portfolio_id === "string" ? input.portfolio_id : null
  )
  const product = await resolveProduct({
    product_id: typeof input.product_id === "string" ? input.product_id : null,
    query: typeof input.query === "string" ? input.query : null,
    live: Boolean(input.live),
  })

  const currentMap = await loadHoldingMeta(portfolioId)
  const current = currentMap.get(product.id) ?? defaultMeta(portfolioId, product.id)
  const next: HoldingMeta = {
    ...current,
    incoming_qty:
      input.incoming_qty === undefined
        ? current.incoming_qty
        : (() => {
            const qty = Number(input.incoming_qty)
            if (!Number.isInteger(qty) || qty < 0) {
              throw new BotServiceError("incoming_qty must be a non-negative integer")
            }
            return qty
          })(),
    personal_collection:
      input.personal_collection === undefined
        ? current.personal_collection
        : Boolean(input.personal_collection),
    listed_for_sale:
      input.listed_for_sale === undefined ? current.listed_for_sale : Boolean(input.listed_for_sale),
    notes: input.notes === undefined ? current.notes : typeof input.notes === "string" ? input.notes : null,
    updated_at: new Date().toISOString(),
  }

  const preview = { dry_run: dryRun, holding_meta: next, product: candidate(product) }
  if (dryRun) return preview

  const { data, error } = await supabase
    .from("holding_meta")
    .upsert(next, { onConflict: "portfolio_id,product_id" })
    .select("*")
    .single()
  if (error) throw new BotServiceError(error.message, 500)
  const result = { dry_run: false, holding_meta: data }
  await writeBotAudit({ keyId: actor.keyId, action: "set_holding_meta", payload: input, result })
  return result
}

export async function deleteBotTransaction(actor: ActorRef, id: string, dryRun = false) {
  const { data: existing, error } = await supabase.from("transactions").select("*").eq("id", id).maybeSingle()
  if (error) throw new BotServiceError(error.message, 500)
  if (!existing) throw new BotServiceError("Transaction not found", 404)
  if (existing.source !== "bot" && existing.source !== "import") {
    throw new BotServiceError("Only bot-created transactions can be deleted through the bot API", 403)
  }

  const groupIds = existing.trade_group_id
    ? (
        await supabase
          .from("transactions")
          .select("*")
          .eq("trade_group_id", existing.trade_group_id)
      ).data ?? [existing]
    : [existing]

  for (const row of groupIds as Transaction[]) {
    if (isAcquisition(row.type)) {
      const siblings = (await loadTransactions(row.portfolio_id, row.product_id)).filter(
        (tx) => tx.id !== row.id && tx.trade_group_id !== existing.trade_group_id
      )
      if (timelineGoesNegative(siblings)) {
        throw new BotServiceError(
          "Deleting this acquisition would cause net holdings to drop below 0."
        )
      }
    }
  }

  const preview = { dry_run: dryRun, deleted: groupIds }
  if (dryRun) return preview

  const deleteQuery = existing.trade_group_id
    ? supabase.from("transactions").delete().eq("trade_group_id", existing.trade_group_id)
    : supabase.from("transactions").delete().eq("id", id)
  const { error: deleteError } = await deleteQuery
  if (deleteError) throw new BotServiceError(deleteError.message, 500)
  if (existing.trade_group_id) {
    await supabase.from("trade_groups").delete().eq("id", existing.trade_group_id)
  }
  await afterMutation(existing.portfolio_id)
  const result = { dry_run: false, deleted: groupIds }
  await writeBotAudit({
    keyId: actor.keyId,
    action: "delete_transaction",
    payload: { id },
    result,
  })
  return result
}

export async function importRows(actor: ActorRef, input: Record<string, unknown>) {
  const dryRun = input.dry_run !== false
  const rows = parseImportRows(input)
  const results = []
  for (const [index, row] of rows.entries()) {
    try {
      if (row.type === "trade") {
        results.push({
          index,
          ok: true,
          result: await logTrade(actor, { ...row, dry_run: dryRun, source: "import" }),
        })
      } else {
        results.push({
          index,
          ok: true,
          result: await logTransaction(actor, { ...row, dry_run: dryRun, source: "import" }),
        })
      }
    } catch (error) {
      results.push({
        index,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        details: error instanceof BotServiceError ? error.details : undefined,
      })
    }
  }
  const summary = {
    dry_run: dryRun,
    total: rows.length,
    succeeded: results.filter((row) => row.ok).length,
    failed: results.filter((row) => !row.ok).length,
    results,
  }
  if (!dryRun) {
    await writeBotAudit({ keyId: actor.keyId, action: "import", payload: { count: rows.length }, result: summary })
  }
  return summary
}

function parseImportRows(input: Record<string, unknown>): Array<Record<string, unknown>> {
  if (Array.isArray(input.rows)) return input.rows as Array<Record<string, unknown>>
  if (typeof input.csv === "string") return parseCsv(input.csv)
  throw new BotServiceError("Provide rows (JSON array) or csv (string)")
}

function parseCsv(csv: string): Array<Record<string, unknown>> {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 2) throw new BotServiceError("CSV must include a header and at least one row")
  const headers = splitCsvLine(lines[0]).map((header) => header.trim())
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line)
    const row: Record<string, unknown> = {}
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? ""
    })
    return row
  })
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = []
  let current = ""
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        quoted = !quoted
      }
    } else if (char === "," && !quoted) {
      cells.push(current)
      current = ""
    } else {
      current += char
    }
  }
  cells.push(current)
  return cells
}

function groupByProduct(txs: Transaction[]) {
  const byProduct = new Map<string, { txs: Transaction[]; product: Product | undefined }>()
  for (const tx of txs as Array<Transaction & { product?: Product }>) {
    const entry = byProduct.get(tx.product_id) ?? { txs: [], product: tx.product }
    entry.txs.push(tx)
    if (!entry.product && tx.product) entry.product = tx.product
    byProduct.set(tx.product_id, entry)
  }
  return byProduct
}

function candidate(product: Product): ProductCandidate {
  return {
    id: product.id,
    name: product.name,
    set_id: product.set_id,
    set_name: product.set_name,
    tcgplayer_id: product.tcgplayer_id,
    current_price: product.current_price == null ? null : Number(product.current_price),
  }
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}
