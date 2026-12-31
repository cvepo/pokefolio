-- 010_price_history_backfill.sql
-- Marks products whose JustTCG 1-year price history has been stored.
-- Sync uses a NULL value to repair holdings whose charts were clipped to the
-- purchase date. Run once in the Supabase SQL editor.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS price_history_backfilled_at timestamptz;
