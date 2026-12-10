-- 009 ticket lists (I-11): a customer's own tickets, newest first, without a full scan.

-- Up Migration
CREATE INDEX idx_queue_tickets_customer ON queue_tickets (customer_id, id DESC);

-- Down Migration
DROP INDEX idx_queue_tickets_customer;
