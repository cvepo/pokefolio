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

## 1b. Run migration 011

In the Supabase SQL editor, run `supabase/migrations/011_trade_edge.sql` after 010.

That migration:

- Adds `trade_groups` so each trade can record `cash_in` (cash received) and `cash_out` (cash paid)
- Backfills a group row for existing trades, including the Dec 26 Sea and Sky trade and the Dec 31 tin trade
- Fills missing `trade_market_price` from the latest price snapshot on or before the trade date

Cost basis is unchanged. After this runs, set cash on any existing trade that included cash. The Dec 31 tin trade received $75 cash; that amount was previously folded into item values, so record it with `PATCH /api/bot/trades/:trade_group_id` (`{ "cash_in": 75 }`) or from the Transactions tab.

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
| GET | `/pokefolio/api/bot/trades` | read | List trades with market out/in, cash, and edge. Optional `trade_group_id` |
| GET | `/pokefolio/api/bot/trades/:id` | read | One trade's edge |
| POST | `/pokefolio/api/bot/trades` | write | Log a linked trade |
| PATCH | `/pokefolio/api/bot/trades/:id` | write | Set `cash_in` / `cash_out` on an existing trade |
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

`percent: 80` means 80% of the market price on the trade date. The computed unit value is stored on `transactions.price` so FIFO treats `trade_in` like a buy and `trade_out` like a sell. Existing `buy` / `sell` rows are unchanged.

Every leg also stores `trade_market_price`, the market price at trade time, including agreed-value legs. Trade edge is a separate measurement:

```
market out = market value of items traded away + cash paid
market in  = market value of items received + cash received
edge       = market in − market out
edge %     = edge / market out
```

Cash does not change FIFO. Pass `cash_in` for cash received and `cash_out` for cash paid.

Example:

```bash
curl -X POST "$BASE/api/bot/trades" \
  -H "Authorization: Bearer $POKEFOLIO_BOT_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "dry_run": true,
    "idempotency_key": "trade-2026-12-31-tins",
    "transaction_date": "2026-12-31",
    "cash_in": 75,
    "valuation": { "mode": "agreed_value", "value": 18, "basis": "unit" },
    "out": [{ "query": "Eevee tin", "quantity": 16 }],
    "in": [{ "query": "Heavy Hitters", "quantity": 2, "valuation": { "mode": "agreed_value", "value": 100 } }]
  }'
```

The response includes `edge` with `market_out`, `market_in`, `cash_in`, `cash_out`, `edge`, and `edge_percent`.

Read edge later:

```bash
curl "$BASE/api/bot/trades" -H "Authorization: Bearer $POKEFOLIO_BOT_KEY"
curl "$BASE/api/bot/trades?trade_group_id=<uuid>" -H "Authorization: Bearer $POKEFOLIO_BOT_KEY"
```

`GET /api/bot/trades` returns each trade plus a `summary` with `total_edge` and `average_edge_percent`.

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
- `list_trades`
- `search_product`
- `log_transaction`
- `log_trade`
- `update_trade_cash`
- `update_transaction`
- `set_holding_meta`

Write tools require the `write` scope. Read tools require `read` (a write-scoped key can also read).

## 5. Security model

- Bot keys are SHA-256 hashed and compared in constant time.
- Revoked keys (`revoked_at` set) are rejected.
- Bot keys cannot delete portfolios, change app settings, or trigger `/api/sync`.
- The Supabase service-role key stays on the server.
- Bot writes are recorded in `bot_audit_log`.
