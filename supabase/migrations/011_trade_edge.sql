-- 011_trade_edge.sql
-- Record cash on a trade and keep a trade-group row so edge can be measured
-- from market value at trade time. Cost basis / FIFO is unchanged.
--
-- Run once in the Supabase SQL editor after 010. The app can still read
-- existing trades if this has not been applied yet (cash defaults to 0 and
-- missing trade_market_price falls back to price history), but new trades
-- that include cash need this table.

CREATE TABLE IF NOT EXISTS trade_groups (
  id                uuid PRIMARY KEY,
  portfolio_id      uuid NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  transaction_date  date NOT NULL,
  cash_in           decimal(10,2) NOT NULL DEFAULT 0 CHECK (cash_in >= 0),
  cash_out          decimal(10,2) NOT NULL DEFAULT 0 CHECK (cash_out >= 0),
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trade_groups_portfolio_date
  ON trade_groups (portfolio_id, transaction_date DESC);

-- Existing trades (including the Dec 26 Sea and Sky trade and the Dec 31 tin
-- trade) get a group row with cash 0. If a trade included cash that was folded
-- into item values, set cash_in / cash_out on that group after this runs.
INSERT INTO trade_groups (id, portfolio_id, transaction_date, cash_in, cash_out, notes)
SELECT
  t.trade_group_id,
  MIN(t.portfolio_id::text)::uuid,
  MIN(t.transaction_date),
  0,
  0,
  NULL
FROM transactions t
WHERE t.trade_group_id IS NOT NULL
GROUP BY t.trade_group_id
ON CONFLICT (id) DO NOTHING;

-- Fill missing market-at-trade prices from the latest snapshot on or before
-- the trade date. Stored trade_market_price values are left alone.
UPDATE transactions AS t
SET trade_market_price = snap.price
FROM (
  SELECT DISTINCT ON (t2.id)
    t2.id,
    ps.price
  FROM transactions t2
  JOIN price_snapshots ps
    ON ps.product_id = t2.product_id
   AND ps.snapshot_date <= t2.transaction_date
  WHERE t2.type IN ('trade_in', 'trade_out')
    AND t2.trade_market_price IS NULL
  ORDER BY t2.id, ps.snapshot_date DESC
) AS snap
WHERE t.id = snap.id;

ALTER TABLE trade_groups ENABLE ROW LEVEL SECURITY;
