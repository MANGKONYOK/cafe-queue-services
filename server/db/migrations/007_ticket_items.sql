-- 007 ticket items (F-05, BR-13): the counter menu and the items attached to a ticket.

-- Up Migration
CREATE TABLE menu_items (
  id           SERIAL PRIMARY KEY,
  category_id  INTEGER      NOT NULL REFERENCES service_categories (id),
  code         VARCHAR(40)  NOT NULL UNIQUE,
  name         VARCHAR(120) NOT NULL,
  description  TEXT,
  price_thb    INTEGER      NOT NULL CHECK (price_thb > 0),
  is_available BOOLEAN      NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE ticket_items (
  id               SERIAL PRIMARY KEY,
  ticket_id        INTEGER     NOT NULL REFERENCES queue_tickets (id) ON DELETE CASCADE,
  menu_item_id     INTEGER     NOT NULL REFERENCES menu_items (id),
  added_by_user_id INTEGER     NOT NULL REFERENCES users (id),
  quantity         INTEGER     NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  brew_note        VARCHAR(160),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_ticket_items_ticket ON ticket_items (ticket_id, id);

-- Down Migration
DROP TABLE ticket_items;
DROP TABLE menu_items;
