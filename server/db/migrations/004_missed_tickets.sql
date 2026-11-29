-- 004 missed tickets (issue #28): a called guest who does not arrive in 60 s becomes MISSED,
-- and staff may restore the ticket once, within 8 hours, to the front of the queue.

-- Up Migration
ALTER TABLE queue_tickets DROP CONSTRAINT queue_tickets_status_check;
ALTER TABLE queue_tickets ADD CONSTRAINT queue_tickets_status_check
  CHECK (status IN ('WAITING', 'CALLED', 'SERVING', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'MISSED'));

ALTER TABLE queue_tickets
  ADD COLUMN missed_at     TIMESTAMPTZ,
  ADD COLUMN restored_at   TIMESTAMPTZ,
  ADD COLUMN restore_count INTEGER NOT NULL DEFAULT 0 CHECK (restore_count BETWEEN 0 AND 1);

-- BR-01: a MISSED ticket is still the guest's active ticket at that counter.
DROP INDEX one_active_ticket;
CREATE UNIQUE INDEX one_active_ticket ON queue_tickets (customer_id, category_id)
  WHERE status IN ('WAITING', 'CALLED', 'SERVING', 'MISSED');

-- Down Migration
UPDATE queue_tickets SET status = 'NO_SHOW', no_show_at = COALESCE(no_show_at, missed_at) WHERE status = 'MISSED';
DROP INDEX one_active_ticket;
CREATE UNIQUE INDEX one_active_ticket ON queue_tickets (customer_id, category_id)
  WHERE status IN ('WAITING', 'CALLED', 'SERVING');
ALTER TABLE queue_tickets DROP COLUMN restore_count, DROP COLUMN restored_at, DROP COLUMN missed_at;
ALTER TABLE queue_tickets DROP CONSTRAINT queue_tickets_status_check;
ALTER TABLE queue_tickets ADD CONSTRAINT queue_tickets_status_check
  CHECK (status IN ('WAITING', 'CALLED', 'SERVING', 'COMPLETED', 'NO_SHOW', 'CANCELLED'));
