-- 005 ticket recall (F-06, BR-14): how many times a CALLED guest was called again, and when.

-- Up Migration
ALTER TABLE queue_tickets
  ADD COLUMN recall_count     INTEGER NOT NULL DEFAULT 0 CHECK (recall_count >= 0),
  ADD COLUMN last_recalled_at TIMESTAMPTZ;

-- Down Migration
ALTER TABLE queue_tickets DROP COLUMN last_recalled_at, DROP COLUMN recall_count;
