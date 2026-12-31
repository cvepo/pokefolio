import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import type { BotActor } from "./auth"
import { requireScope } from "./auth"
import {
  BotServiceError,
  getPortfolio,
  listHoldings,
  listTrades,
  listTransactions,
  logTrade,
  logTransaction,
  searchProducts,
  setHoldingMeta,
  updateTradeCash,
  updateTransaction,
} from "./service"

function textResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  }
}

function errorResult(error: unknown) {
  const message =
    error instanceof BotServiceError
      ? JSON.stringify({ error: error.message, details: error.details ?? null })
      : error instanceof Error
        ? error.message
        : "Unexpected error"
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  }
}

function denyWrite(actor: BotActor) {
  const denied = requireScope(actor, "write")
  if (!denied) return null
  return errorResult(denied.error)
}

export function createPokefolioMcpServer(actor: BotActor) {
  const server = new McpServer({ name: "pokefolio", version: "1.0.0" })

  server.registerTool(
    "get_portfolio",
    {
      description: "Read portfolio summaries, including market value, cost basis, and incoming quantity.",
      inputSchema: {
        portfolio_id: z.string().optional().describe("Portfolio UUID. Optional when only one portfolio exists."),
      },
    },
    async ({ portfolio_id }) => {
      const denied = requireScope(actor, "read")
      if (denied) return errorResult(denied.error)
      try {
        return textResult(await getPortfolio(portfolio_id))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "list_holdings",
    {
      description:
        "List holdings with FIFO cost, incoming quantity, personal-collection, and listed-for-sale flags.",
      inputSchema: {
        portfolio_id: z.string().optional(),
        status: z.enum(["held", "sold", "all"]).optional(),
        incoming: z.boolean().optional(),
        personal_collection: z.boolean().optional(),
        listed_for_sale: z.boolean().optional(),
      },
    },
    async (args) => {
      const denied = requireScope(actor, "read")
      if (denied) return errorResult(denied.error)
      try {
        return textResult(
          await listHoldings(args.portfolio_id, {
            status: args.status,
            incoming: args.incoming,
            personal_collection: args.personal_collection,
            listed_for_sale: args.listed_for_sale,
          })
        )
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "list_transactions",
    {
      description: "List buy, sell, and trade transactions for a portfolio.",
      inputSchema: {
        portfolio_id: z.string().optional(),
        product_id: z.string().optional(),
        query: z.string().optional(),
        live: z.boolean().optional(),
      },
    },
    async (args) => {
      const denied = requireScope(actor, "read")
      if (denied) return errorResult(denied.error)
      try {
        return textResult(await listTransactions(args))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "search_product",
    {
      description:
        "Search cached products first. Set live=true to fall back to JustTCG. Ambiguous matches return candidates.",
      inputSchema: {
        query: z.string(),
        live: z.boolean().optional(),
      },
    },
    async ({ query, live }) => {
      const denied = requireScope(actor, "read")
      if (denied) return errorResult(denied.error)
      try {
        return textResult(await searchProducts({ query, live }))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "log_transaction",
    {
      description: "Log a buy or sell. Supports dry_run and idempotency_key.",
      inputSchema: {
        type: z.enum(["buy", "sell"]),
        quantity: z.number().int().positive(),
        price: z.number().nonnegative(),
        portfolio_id: z.string().optional(),
        product_id: z.string().optional(),
        query: z.string().optional(),
        transaction_date: z.string().optional(),
        notes: z.string().optional(),
        idempotency_key: z.string().optional(),
        dry_run: z.boolean().optional(),
        live: z.boolean().optional(),
      },
    },
    async (args) => {
      const denied = denyWrite(actor)
      if (denied) return denied
      try {
        return textResult(await logTransaction({ keyId: actor.keyId }, args))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "list_trades",
    {
      description:
        "List trades with market value out, market value in, cash, and trade edge. Omit trade_group_id for every trade plus a running total.",
      inputSchema: {
        portfolio_id: z.string().optional(),
        trade_group_id: z.string().optional(),
      },
    },
    async (args) => {
      const denied = requireScope(actor, "read")
      if (denied) return errorResult(denied.error)
      try {
        return textResult(await listTrades(args))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "log_trade",
    {
      description:
        "Log a linked trade. Each leg is valued at a market percentage (e.g. 80) or an explicit agreed trade value. cash_in is cash received; cash_out is cash paid. Edge uses market value at trade time, not FIFO cost basis.",
      inputSchema: {
        portfolio_id: z.string().optional(),
        transaction_date: z.string().optional(),
        notes: z.string().optional(),
        idempotency_key: z.string().optional(),
        dry_run: z.boolean().optional(),
        live: z.boolean().optional(),
        cash_in: z.number().nonnegative().optional().describe("Cash received on this trade."),
        cash_out: z.number().nonnegative().optional().describe("Cash paid on this trade."),
        valuation: z
          .object({
            mode: z.enum(["market_percent", "agreed_value"]),
            percent: z.number().optional(),
            value: z.number().optional(),
            basis: z.enum(["unit", "total"]).optional(),
          })
          .optional(),
        out: z
          .array(
            z.object({
              product_id: z.string().optional(),
              query: z.string().optional(),
              quantity: z.number().int().positive(),
              notes: z.string().optional(),
              valuation: z
                .object({
                  mode: z.enum(["market_percent", "agreed_value"]),
                  percent: z.number().optional(),
                  value: z.number().optional(),
                  basis: z.enum(["unit", "total"]).optional(),
                })
                .optional(),
            })
          )
          .optional(),
        in: z
          .array(
            z.object({
              product_id: z.string().optional(),
              query: z.string().optional(),
              quantity: z.number().int().positive(),
              notes: z.string().optional(),
              valuation: z
                .object({
                  mode: z.enum(["market_percent", "agreed_value"]),
                  percent: z.number().optional(),
                  value: z.number().optional(),
                  basis: z.enum(["unit", "total"]).optional(),
                })
                .optional(),
            })
          )
          .optional(),
      },
    },
    async (args) => {
      const denied = denyWrite(actor)
      if (denied) return denied
      try {
        return textResult(await logTrade({ keyId: actor.keyId }, args))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "update_trade_cash",
    {
      description:
        "Set cash received (cash_in) or cash paid (cash_out) on an existing trade group. Does not change FIFO cost basis.",
      inputSchema: {
        trade_group_id: z.string(),
        cash_in: z.number().nonnegative().optional(),
        cash_out: z.number().nonnegative().optional(),
        dry_run: z.boolean().optional(),
      },
    },
    async ({ trade_group_id, ...patch }) => {
      const denied = denyWrite(actor)
      if (denied) return denied
      try {
        return textResult(await updateTradeCash({ keyId: actor.keyId }, trade_group_id, patch))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "update_transaction",
    {
      description: "Update quantity, price, date, or notes on an existing transaction.",
      inputSchema: {
        id: z.string(),
        quantity: z.number().int().positive().optional(),
        price: z.number().nonnegative().optional(),
        transaction_date: z.string().optional(),
        notes: z.string().nullable().optional(),
        dry_run: z.boolean().optional(),
      },
    },
    async ({ id, ...patch }) => {
      const denied = denyWrite(actor)
      if (denied) return denied
      try {
        return textResult(await updateTransaction({ keyId: actor.keyId }, id, patch))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  server.registerTool(
    "set_holding_meta",
    {
      description:
        "Set incoming quantity, personal collection, listed-for-sale, and notes for a holding.",
      inputSchema: {
        portfolio_id: z.string().optional(),
        product_id: z.string().optional(),
        query: z.string().optional(),
        incoming_qty: z.number().int().nonnegative().optional(),
        personal_collection: z.boolean().optional(),
        listed_for_sale: z.boolean().optional(),
        notes: z.string().nullable().optional(),
        dry_run: z.boolean().optional(),
        live: z.boolean().optional(),
      },
    },
    async (args) => {
      const denied = denyWrite(actor)
      if (denied) return denied
      try {
        return textResult(await setHoldingMeta({ keyId: actor.keyId }, args))
      } catch (error) {
        return errorResult(error)
      }
    }
  )

  return server
}
