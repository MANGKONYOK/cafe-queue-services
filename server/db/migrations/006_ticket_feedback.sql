-- 006 ticket feedback (F-07, BR-08): one 1-5 star rating per completed ticket, by its owner.

-- Up Migration
CREATE TABLE ticket_feedback (
  id          SERIAL PRIMARY KEY,
  ticket_id   INTEGER     NOT NULL UNIQUE REFERENCES queue_tickets (id) ON DELETE CASCADE,
  customer_id INTEGER     NOT NULL REFERENCES users (id),
  rating      INTEGER     NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     VARCHAR(500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Down Migration
DROP TABLE ticket_feedback;
