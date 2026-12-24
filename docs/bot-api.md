# Pokéfolio bot API

This is the integration surface for pokebot (and any other assistant) to read Enzo's sealed portfolio and log buys, sells, trades, incoming inventory, and holding metadata. The bot talks to Pokéfolio over HTTPS. It does not use the Supabase service-role key.

Production base URL: `https://www.enzohiu.com/pokefolio`

## 1. Run migration 009

In the Supabase SQL editor, run `supabase/migrations/009_bot_api.sql` after migrations 002–008.

That migration:

- Adds `trade_in` / `trade_out` transactions linked by `trade_group_id`
- Stores trade valuation as either a market percentage or an agreed trade value
- Adds `holding_meta` (`incoming_qty`, `personal_collection`, `listed_for_sale`, notes)
- Adds `source` and unique `idempotency_key` on transactions
- Adds `bot_api_keys` (SHA-256 hashes only) and `bot_audit_log`
- Enables RLS on the new tables, matching the rest of the schema

Do not run this against a database until the app deploy that understands trades is live, or existing FIFO screens will see unknown transaction types.

## 2. Generate a bot API key

Preferred: open Settings while logged in and use **Bot API keys**.

CLI (needs the service-role key in the environment):

```bash
node scripts/bot-keys.mjs create --name pokebot --scopes read,write
node scripts/bot-keys.mjs list
node scripts/bot-keys.mjs revoke --id <uuid>
```

The raw token looks like `pkb_…` and is shown once. Store it as the assistant's secret. Pokéfolio keeps only the hash.

Admin password and `CRON_SECRET` are not bot credentials.

## 3. REST

All `/api/bot/*` routes require `Authorization: Bearer <token>`.

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/pokefolio/api/bot/portfolio` | read | Portfolio summary |
| GET | `/pokefolio/api/bot/holdings` | read | Holdings; filters: `status`, `incoming`, `personal_collection`, `listed_for_sale` |
| GET | `/pokefolio/api/bot/transactions` | read | Transaction list |
| GET | `/pokefolio/api/bot/products/search?q=` | read | Cached-first product search (`live=true` hits JustTCG) |
| POST | `/pokefolio/api/bot/transactions` | write | Log a buy or sell |
| POST | `/pokefolio/api/bot/trades` | write | Log a linked trade |
| PATCH | `/pokefolio/api/bot/transactions/:id` | write | Update quantity, price, date, notes |
| POST | `/pokefolio/api/bot/holdings/meta` | write | Incoming qty, personal collection, listed for sale, notes |
| POST | `/pokefolio/api/bot/import` | write | Bulk JSON `rows` or `csv`; defaults to `dry_run: true` |
| DELETE | `/pokefolio/api/bot/transactions/:id` | write | Delete a bot/import transaction only |

Key management stays behind the admin cookie:

- `GET/POST /pokefolio/api/bot/keys`
- `DELETE /pokefolio/api/bot/keys/:id`

### Product matching

If a write supplies `query` instead of `product_id`, Pokéfolio searches the cached `products` table first. A unique match is used. Several matches return HTTP 409 with `candidates` rather than guessing. JustTCG is called only when `live: true` (or the cache misses and live search was requested).

### Dry run and idempotency

Every write accepts `dry_run: true` and returns the preview (matched product, computed trade cost basis, resulting holding) without mutating data.

`idempotency_key` makes retries safe. A repeated key returns the original rows with `idempotent_replay: true`.

### Trades

Cost basis is either:

```json
{ "mode": "market_percent", "percent": 80 }
```

or

```json
{ "mode": "agreed_value", "value": 125, "basis": "unit" }
```

`percent: 80` means 80% of the current cached market price. The computed unit value is stored on `transactions.price` so FIFO treats `trade_in` like a buy and `trade_out` like a sell. Existing `buy` / `sell` rows are unchanged.

Example:

```bash
curl -X POST "$BASE/api/bot/trades" \
  -H "Authorization: Bearer $POKEFOLIO_BOT_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "dry_run": true,
    "idempotency_key": "trade-2026-12-24-1",
    "valuation": { "mode": "market_percent", "percent": 85 },
    "out": [{ "query": "151 Elite Trainer Box", "quantity": 1 }],
    "in": [{ "product_id": "…", "quantity": 1, "valuation": { "mode": "agreed_value", "value": 140 } }]
  }'
```

## 4. MCP

Connect the assistant to:

```
https://www.enzohiu.com/pokefolio/api/mcp
```

with header `Authorization: Bearer <token>`.

The endpoint speaks Streamable HTTP. Tools:

- `get_portfolio`
- `list_holdings`
- `list_transactions`
- `search_product`
- `log_transaction`
- `log_trade`
- `update_transaction`
- `set_holding_meta`

Write tools require the `write` scope. Read tools require `read` (a write-scoped key can also read).

## 5. Security model

- Bot keys are SHA-256 hashed and compared in constant time.
- Revoked keys (`revoked_at` set) are rejected.
- Bot keys cannot delete portfolios, change app settings, or trigger `/api/sync`.
- The Supabase service-role key stays on the server.
- Bot writes are recorded in `bot_audit_log`.
