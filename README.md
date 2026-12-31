# Pokéfolio

Personal Pokémon TCG sealed collection tracker.

Built mainly for tracking booster boxes, ETBs, tins, and other sealed products across multiple collections with historical value tracking and transaction history.

Started as a replacement for spreadsheets and slowly turned into a full collection dashboard.

---

# Current Features

- Multiple portfolios/collections
- Buy/sell transaction history
- Dedicated transactions ledger tab with trade grouping and trade-edge totals
- Historical value charts
- Realized/unrealized value tracking
- Daily price syncing
- Product search + caching
- Portfolio analytics dashboard
- Light/dark mode
- Password-gated single-user setup

---

# Stack

Frontend:
- Next.js 16
- React 19
- TypeScript
- Tailwind CSS
- Recharts

Backend / Data:
- Supabase Postgres
- JustTCG API
- Vercel Cron

---

# Running Locally

## Requirements

- Node.js 18+
- Supabase project
- JustTCG API key

## Install

```bash
npm install
```

Create `.env.local`

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
ADMIN_PASSWORD=
JUSTTCG_API_KEY=
CRON_SECRET=
```

`SUPABASE_SERVICE_ROLE_KEY` must **not** carry a `NEXT_PUBLIC_` prefix — it is
server-only. All database access happens in `/api/*` route handlers via
`src/lib/supabase-server.ts`; the browser never queries Supabase directly.

`CRON_SECRET` must also be set in Vercel, or the scheduled sync is rejected by
`src/proxy.ts`.

Run database setup, in order:

```txt
supabase/schema.sql
supabase/migrations/002_transactions.sql
supabase/migrations/003_sync_log_and_schedule.sql
supabase/migrations/004_enable_rls.sql   ← only after Settings shows "service-role"
supabase/migrations/005_analytics_snapshots.sql
supabase/migrations/006_snapshot_positions.sql
supabase/migrations/007_insight_events.sql
supabase/migrations/008_product_category_override.sql
supabase/migrations/009_bot_api.sql
supabase/migrations/010_price_history_backfill.sql
supabase/migrations/011_trade_edge.sql
```

Bot / MCP access for pokebot is documented in [`docs/bot-api.md`](docs/bot-api.md).


Start dev server:

```bash
npm run dev
```

---

# Notes

The app is intentionally single-user and optimized around free-tier infrastructure.

Most of the logic revolves around:
- transaction history
- historical snapshots
- FIFO tracking
- minimizing API usage

The JustTCG free tier is heavily rate limited:

```txt
1000 requests/month
100 requests/day
10 requests/minute
```

Because of that:
- searches are cached
- syncing is batched
- charts are rebuilt locally from stored snapshots instead of constantly hitting the API

Historical data coverage depends on what JustTCG has available for each product.
