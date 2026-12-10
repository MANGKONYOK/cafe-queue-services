import type pg from "pg";
import type { Pool } from "../db/pool.js";
import { withTx } from "../db/tx.js";
import { ACTIVE_STATUSES, TRANSITIONS, formatTicketCode, type TicketStatus } from "../domain/tickets.js";
import { categoryClosed, duplicateActive, invalidTransition, notFound, queueEmpty, restoreWindowClosed } from "../errors.js";
import { RESTORE_WINDOW, sweepMissed } from "./missed.js";

/** BR-10 + #28: restored tickets first (earliest restore first), then the rest by sequence number. */
const CALL_ORDER = "restored_at IS NULL, restored_at, seq_no";

const STAMP_COLUMN: Partial<Record<TicketStatus, string>> = {
  SERVING: "serving_started_at",
  COMPLETED: "completed_at",
  NO_SHOW: "no_show_at",
  CANCELLED: "cancelled_at",
};
const NOTE_COLUMN: Partial<Record<TicketStatus, string>> = {
  COMPLETED: "completion_summary",
  NO_SHOW: "no_show_note",
  CANCELLED: "cancel_reason",
};

const logEvent = (c: pg.PoolClient, ticketId: number, actorId: number, from: TicketStatus | null, to: TicketStatus, note: string | null) =>
  c.query("INSERT INTO ticket_events (ticket_id, actor_id, from_status, to_status, note) VALUES ($1, $2, $3, $4, $5)", [
    ticketId, actorId, from, to, note,
  ]);

// FR-03 (BR-01, BR-02, BR-07, NFR-06): next_seq + 1 locks the counter row, and a refused join consumes no number.
export async function joinQueue(
  pool: Pool,
  customerId: number,
  input: { categoryId: number; partySize: number; specialRequests: string | null },
): Promise<number> {
  return withTx(pool, async (c) => {
    const seq = await c.query(
      `UPDATE service_categories SET next_seq = next_seq + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND is_open RETURNING next_seq - 1 AS seq_no, prefix`,
      [input.categoryId],
    );
    if (!seq.rowCount) {
      const exists = await c.query("SELECT 1 FROM service_categories WHERE id = $1", [input.categoryId]);
      throw exists.rowCount ? categoryClosed() : notFound();
    }
    const dup = await c.query(
      "SELECT 1 FROM queue_tickets WHERE customer_id = $1 AND category_id = $2 AND status = ANY($3)",
      [customerId, input.categoryId, ACTIVE_STATUSES],
    );
    if (dup.rowCount) throw duplicateActive();

    const { seq_no, prefix } = seq.rows[0];
    try {
      const ins = await c.query(
        `INSERT INTO queue_tickets (ticket_code, category_id, customer_id, seq_no, party_size, special_requests)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [formatTicketCode(prefix, seq_no), input.categoryId, customerId, seq_no, input.partySize, input.specialRequests],
      );
      await logEvent(c, ins.rows[0].id, customerId, null, "WAITING", null);
      return ins.rows[0].id as number;
    } catch (err) {
      if ((err as { constraint?: string }).constraint === "one_active_ticket") throw duplicateActive();
      throw err;
    }
  });
}

/** A locked row that changed while we waited drops out of `LIMIT 1`; looking again sees the new state. */
const PICK_ATTEMPTS = 3;

// BR-10 (I-10): the counter lock makes calls on one counter take turns; the ticket lock waits, so the oldest is never skipped.
export async function callNext(pool: Pool, staffId: number, categoryId: number, counterName: string | null): Promise<number> {
  return withTx(pool, async (c) => {
    await c.query("SELECT 1 FROM service_categories WHERE id = $1 FOR NO KEY UPDATE", [categoryId]);
    await sweepMissed(c);
    let id: number | undefined;
    for (let attempt = 0; attempt < PICK_ATTEMPTS && id === undefined; attempt++) {
      const next = await c.query(
        `SELECT id FROM queue_tickets WHERE category_id = $1 AND status = 'WAITING'
         ORDER BY ${CALL_ORDER} LIMIT 1 FOR UPDATE`,
        [categoryId],
      );
      id = next.rows[0]?.id;
    }
    if (id === undefined) throw queueEmpty();
    await c.query(
      `UPDATE queue_tickets SET status = 'CALLED', called_at = CURRENT_TIMESTAMP, counter_name = $2, assigned_staff_id = $3
       WHERE id = $1 AND status = 'WAITING'`,
      [id, counterName, staffId],
    );
    await logEvent(c, id, staffId, "WAITING", "CALLED", null);
    return id;
  });
}

/** BR-04: lock the row, check the current status, update and log in one transaction. */
export async function transition(
  pool: Pool,
  actorId: number,
  ticketId: number,
  allowedFrom: TicketStatus[],
  to: TicketStatus,
  note: string | null,
): Promise<void> {
  await withTx(pool, async (c) => {
    const cur = await c.query("SELECT status FROM queue_tickets WHERE id = $1 FOR UPDATE", [ticketId]);
    if (!cur.rowCount) throw notFound();
    const from = cur.rows[0].status as TicketStatus;
    if (!allowedFrom.includes(from)) throw invalidTransition(from, to);
    const sets = ["status = $2", `${STAMP_COLUMN[to]} = CURRENT_TIMESTAMP`];
    const params: unknown[] = [ticketId, to];
    if (NOTE_COLUMN[to]) sets.push(`${NOTE_COLUMN[to]} = $${params.push(note)}`);
    if (to === "SERVING") sets.push(`assigned_staff_id = $${params.push(actorId)}`); // I-15: who serves, not who called
    await c.query(`UPDATE queue_tickets SET ${sets.join(", ")} WHERE id = $1`, params);
    await logEvent(c, ticketId, actorId, from, to, note);
  });
}

// BR-16: a MISSED guest goes first in line, once, within 8 hours; callers sweep first, so a late one is NO_SHOW (N-04: only an expired window says so).
export async function restoreTicket(pool: Pool, actorId: number, ticketId: number): Promise<void> {
  await withTx(pool, async (c) => {
    const cur = await c.query(
      `SELECT status, missed_at, restore_count, missed_at <= now() - ${RESTORE_WINDOW} AS expired
       FROM queue_tickets WHERE id = $1 FOR UPDATE`,
      [ticketId],
    );
    if (!cur.rowCount) throw notFound();
    const { status, missed_at, restore_count, expired } = cur.rows[0];
    if (missed_at && restore_count === 0 && expired) throw restoreWindowClosed();
    const { from, to } = TRANSITIONS.restore;
    if (!from.includes(status)) throw invalidTransition(status, to);
    await c.query(
      `UPDATE queue_tickets SET status = 'WAITING', restored_at = CURRENT_TIMESTAMP, restore_count = restore_count + 1
       WHERE id = $1`,
      [ticketId],
    );
    await logEvent(c, ticketId, actorId, status, to, null);
  });
}
