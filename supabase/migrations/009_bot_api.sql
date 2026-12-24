-- 009_bot_api.sql
-- Bot/API access for Pokéfolio: trades, holding metadata, idempotent writes,
-- hashed bot API keys, and an audit log. Run once in the Supabase SQL editor.
--
-- This migration does not change existing buy/sell rows. New columns are
-- nullable or defaulted so the current UI keeps working before any bot writes.

-- ---------------------------------------------------------------------------
-- 1. Transactions: trades, source, idempotency, valuation details
-- ---------------------------------------------------------------------------

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_type_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_type_check
  CHECK (type IN ('buy', 'sell', 'trade_in', 'trade_out'));

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS trade_group_id uuid,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'ui',
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS trade_valuation_mode text,
  ADD COLUMN IF NOT EXISTS trade_market_percent decimal(6,2),
  ADD COLUMN IF NOT EXISTS trade_market_price decimal(10,2),
  ADD COLUMN IF NOT EXISTS trade_agreed_value decimal(10,2),
  ADD COLUMN IF NOT EXISTS trade_agreed_basis text;

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_source_check;
ALTER TABLE transactions
  ADD CONSTRAINT transactions_source_check
  CHECK (source IN ('ui', 'bot', 'import'));

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_trade_valuation_mode_check;
ALTER TABLE transactions
  ADD CONSTRAINT transactions_trade_valuation_mode_check
  CHECK (
    trade_valuation_mode IS NULL
    OR trade_valuation_mode IN ('market_percent', 'agreed_value')
  );

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_trade_agreed_basis_check;
ALTER TABLE transactions
  ADD CONSTRAINT transactions_trade_agreed_basis_check
  CHECK (
    trade_agreed_basis IS NULL
    OR trade_agreed_basis IN ('unit', 'total')
  );

-- A trade row must belong to a group; buy/sell rows must not.
ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_trade_group_check;
ALTER TABLE transactions
  ADD CONSTRAINT transactions_trade_group_check
  CHECK (
    (type IN ('trade_in', 'trade_out') AND trade_group_id IS NOT NULL)
    OR (type IN ('buy', 'sell') AND trade_group_id IS NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_idempotency_key
  ON transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_trade_group
  ON transactions (trade_group_id)
  WHERE trade_group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_source
  ON transactions (source);

-- ---------------------------------------------------------------------------
-- 2. Per-(portfolio, product) holding metadata
-- ---------------------------------------------------------------------------
-- incoming_qty is inventory that has been acquired but is not yet in hand.
-- personal_collection marks 1-off keepers that should be excluded from sell
-- recommendations. listed_for_sale is a flag only; it does not change FIFO.

CREATE TABLE IF NOT EXISTS holding_meta (
  portfolio_id         uuid NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  product_id           text NOT NULL REFERENCES products(id),
  incoming_qty         integer NOT NULL DEFAULT 0 CHECK (incoming_qty >= 0),
  personal_collection  boolean NOT NULL DEFAULT false,
  listed_for_sale      boolean NOT NULL DEFAULT false,
  notes                text,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (portfolio_id, product_id)
);

-- ---------------------------------------------------------------------------
-- 3. Bot API keys (hash only — the raw token is shown once at creation)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS bot_api_keys (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  key_hash      text NOT NULL UNIQUE,
  scopes        text[] NOT NULL CHECK (
                  scopes <@ ARRAY['read', 'write']::text[]
                  AND cardinality(scopes) > 0
                ),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

CREATE INDEX IF NOT EXISTS idx_bot_api_keys_active
  ON bot_api_keys (key_hash)
  WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- 4. Audit log of bot write actions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS bot_audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_id      uuid REFERENCES bot_api_keys(id) ON DELETE SET NULL,
  action      text NOT NULL,
  payload     jsonb,
  result      jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bot_audit_log_created
  ON bot_audit_log (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bot_audit_log_key
  ON bot_audit_log (key_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. RLS — same model as 004: enabled, zero policies, service role only
-- ---------------------------------------------------------------------------

ALTER TABLE holding_meta   ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_api_keys   ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_audit_log  ENABLE ROW LEVEL SECURITY;
