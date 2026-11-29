import type pg from "pg";
import type { Pool } from "../db/pool.js";
import { withTx } from "../db/tx.js";
import {
  ACTIVE_STATUSES, CALL_GRACE_SECONDS, RESTORE_WINDOW_HOURS, TRANSITIONS, formatTicketCode, type TicketStatus,
} from "../domain/tickets.js";
import { AppError, notFound } from "../errors.js";

type Db = Pool | pg.PoolClient;

export const duplicateActive = () =>
  new AppError(409, "DUPLICATE_ACTIVE_TICKET", "You already hold an active ticket in this category.");
export const categoryClosed = () => new AppError(409, "CATEGORY_CLOSED", "This counter is paused and not taking new guests.");
export const queueEmpty = () => new AppError(409, "QUEUE_EMPTY", "No guests are waiting at this counter.");
export const invalidTransition = (from: string, to: string) =>
  new AppError(409, "INVALID_STATE_TRANSITION", `A ${from} ticket cannot become ${to}.`, { from, to });
export const restoreWindowClosed = () =>
  new AppError(409, "RESTORE_WINDOW_CLOSED", `This ticket was missed more than ${RESTORE_WINDOW_HOURS} hours ago and can no longer be restored.`);

const GRACE = `make_interval(secs => ${CALL_GRACE_SECONDS})`;
const WINDOW = `make_interval(hours => ${RESTORE_WINDOW_HOURS})`;
const NOTE_MISSED = `Not at the counter within ${CALL_GRACE_SECONDS} seconds of the call.`;
const NOTE_MISSED_AGAIN = "Missed again after a restore.";
const NOTE_EXPIRED = `Not restored within ${RESTORE_WINDOW_HOURS} hours.`;

/**
 * BR-15 / BR-16 (#28), applied lazily: Cloud Run has no background timer, so every queue request first moves
 * CALLED tickets past the 60 s grace to MISSED (or NO_SHOW if already restored once) and MISSED tickets past the
 * 8 h window to NO_SHOW. The times are the real deadlines, not the time of the sweep. Each move logs one event,
 * credited to the staff member who called the ticket. Re-checking the status in the UPDATE makes it idempotent.
 */
export async function sweepMissed(db: Db) {
  await db.query(
    `WITH moved AS (
       UPDATE queue_tickets SET
         status       = CASE WHEN restore_count > 0 THEN 'NO_SHOW' ELSE 'MISSED' END,
         missed_at    = CASE WHEN restore_count > 0 THEN missed_at ELSE called_at + ${GRACE} END,
         no_show_at   = CASE WHEN restore_count > 0 THEN called_at + ${GRACE} ELSE no_show_at END,
         no_show_note = CASE WHEN restore_count > 0 THEN $1 ELSE no_show_note END
       WHERE status = 'CALLED' AND called_at <= now() - ${GRACE}
       RETURNING id, COALESCE(assigned_staff_id, customer_id) AS actor_id, status)
     INSERT INTO ticket_events (ticket_id, actor_id, from_status, to_status, note)
     SELECT id, actor_id, 'CALLED', status, CASE WHEN status = 'NO_SHOW' THEN $1 ELSE $2 END FROM moved`,
    [NOTE_MISSED_AGAIN, NOTE_MISSED],
  );
  await db.query(
    `WITH expired AS (
       UPDATE queue_tickets SET status = 'NO_SHOW', no_show_at = missed_at + ${WINDOW}, no_show_note = $1
       WHERE status = 'MISSED' AND missed_at <= now() - ${WINDOW}
       RETURNING id, COALESCE(assigned_staff_id, customer_id) AS actor_id)
     INSERT INTO ticket_events (ticket_id, actor_id, from_status, to_status, note)
     SELECT id, actor_id, 'MISSED', 'NO_SHOW', $1 FROM expired`,
    [NOTE_EXPIRED],
  );
}

/** BR-10 + #28: restored tickets first (earliest restore first), then the rest by sequence number. */
const CALL_ORDER = "restored_at IS NULL, restored_at, seq_no";

const SELECT_TICKET = `
  SELECT t.*, c.name AS category_name, c.code AS category_code, c.est_mins_per_ticket, u.full_name AS customer_name,
         CASE WHEN t.status = 'WAITING' THEN (
           SELECT count(*)::int FROM queue_tickets w
           WHERE w.category_id = t.category_id AND w.status = 'WAITING'
             AND CASE WHEN t.restored_at IS NULL THEN w.restored_at IS NOT NULL OR w.seq_no < t.seq_no
                      ELSE w.restored_at IS NOT NULL AND (w.restored_at, w.seq_no) < (t.restored_at, t.seq_no) END
         ) END AS ahead_count,
         (SELECT COALESCE(sum(i.quantity), 0)::int FROM ticket_items i WHERE i.ticket_id = t.id) AS item_count,
         f.rating AS feedback_rating, f.comment AS feedback_comment, f.created_at AS feedback_created_at
  FROM queue_tickets t
  JOIN service_categories c ON c.id = t.category_id
  JOIN users u ON u.id = t.customer_id
  LEFT JOIN ticket_feedback f ON f.ticket_id = t.id`;

export interface TicketRow {
  id: number;
  category_id: number;
  customer_id: number;
  status: TicketStatus;
  [key: string]: unknown;
}

const addMs = (d: Date | string, ms: number) => new Date(new Date(d).getTime() + ms).toISOString();

export const toTicket = (r: Record<string, any>) => ({
  id: r.id,
  ticketCode: r.ticket_code,
  categoryId: r.category_id,
  categoryCode: r.category_code,
  categoryName: r.category_name,
  customerId: r.customer_id,
  customerName: r.customer_name,
  partySize: r.party_size,
  specialRequests: r.special_requests,
  status: r.status,
  counterName: r.counter_name,
  assignedStaffId: r.assigned_staff_id,
  completionSummary: r.completion_summary,
  cancelReason: r.cancel_reason,
  noShowNote: r.no_show_note,
  createdAt: r.created_at,
  calledAt: r.called_at,
  servingStartedAt: r.serving_started_at,
  completedAt: r.completed_at,
  cancelledAt: r.cancelled_at,
  noShowAt: r.no_show_at,
  missedAt: r.missed_at,
  restoredAt: r.restored_at,
  restoreCount: r.restore_count,
  // F-06 (BR-14): recall attempts while CALLED.
  recallCount: r.recall_count ?? 0,
  // F-05 (BR-13): sum of the quantities of the attached items.
  itemCount: r.item_count ?? 0,
  // F-07 (BR-08): the owner's rating, or null.
  feedback: r.feedback_rating == null ? null : { rating: r.feedback_rating, comment: r.feedback_comment ?? null, createdAt: r.feedback_created_at },
  lastRecalledAt: r.last_recalled_at ?? null,
  // #28: when a CALLED guest becomes MISSED, and until when a MISSED ticket can be restored.
  callDeadline: r.status === "CALLED" && r.called_at ? addMs(r.called_at, CALL_GRACE_SECONDS * 1000) : null,
  restoreDeadline: r.status === "MISSED" && r.missed_at ? addMs(r.missed_at, RESTORE_WINDOW_HOURS * 3600_000) : null,
  aheadCount: r.ahead_count ?? null,
  // C-19: expected wait until this guest's turn starts; null once no longer WAITING.
  estWaitMins: r.ahead_count == null ? null : r.ahead_count * r.est_mins_per_ticket,
});

export async function findTicket(db: Db, id: number) {
  const { rows } = await db.query(`${SELECT_TICKET} WHERE t.id = $1`, [id]);
  return rows[0] as TicketRow | undefined;
}

export async function listTickets(db: Db, where: { customerId?: number; categoryIds?: number[]; statuses?: TicketStatus[] }) {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (where.customerId !== undefined) clauses.push(`t.customer_id = $${params.push(where.customerId)}`);
  if (where.categoryIds) clauses.push(`t.category_id = ANY($${params.push(where.categoryIds)})`);
  if (where.statuses) clauses.push(`t.status = ANY($${params.push(where.statuses)})`);
  const order = where.customerId !== undefined ? "t.id DESC" : "t.category_id, t.seq_no";
  const { rows } = await db.query(
    `${SELECT_TICKET} ${clauses.length ? "WHERE " + clauses.join(" AND ") : ""} ORDER BY ${order}`,
    params,
  );
  return rows;
}

export async function listEvents(db: Db, ticketId: number) {
  const { rows } = await db.query(
    `SELECT e.id, e.ticket_id, e.from_status, e.to_status, e.note, e.actor_id, e.created_at,
            u.full_name AS actor_name, u.role AS actor_role
     FROM ticket_events e JOIN users u ON u.id = e.actor_id
     WHERE e.ticket_id = $1 ORDER BY e.id`,
    [ticketId],
  );
  return rows.map(toEvent);
}

/** FR-09 (F-06): one audit row with the actor's name and role. */
const toEvent = (e: Record<string, any>) => ({
  id: e.id, ticketId: e.ticket_id, fromStatus: e.from_status, toStatus: e.to_status, note: e.note,
  actorId: e.actor_id, actorName: e.actor_name, actorRole: e.actor_role, createdAt: e.created_at,
});

export const duplicateFeedback = () => new AppError(409, "DUPLICATE_FEEDBACK", "This ticket has already been rated.");

const toFeedback = (f: Record<string, any>) => ({
  id: f.id, ticketId: f.ticket_id, customerId: f.customer_id, rating: f.rating, comment: f.comment, createdAt: f.created_at,
});

/** F-07: the rating of a ticket, or null. */
export async function findFeedback(db: Db, ticketId: number) {
  const { rows } = await db.query("SELECT * FROM ticket_feedback WHERE ticket_id = $1", [ticketId]);
  return rows[0] ? toFeedback(rows[0]) : null;
}

/**
 * BR-08 (F-07): one rating per COMPLETED ticket. The row lock makes the status check and the insert one step;
 * UNIQUE (ticket_id) is the backstop, so two parallel submissions end as one 201 and one 409 DUPLICATE_FEEDBACK.
 */
export async function submitFeedback(pool: Pool, customerId: number, ticketId: number, rating: number, comment: string | null) {
  return withTx(pool, async (c) => {
    const cur = await c.query("SELECT status FROM queue_tickets WHERE id = $1 FOR UPDATE", [ticketId]);
    if (!cur.rowCount) throw notFound();
    if (cur.rows[0].status !== "COMPLETED") {
      throw new AppError(409, "INVALID_STATE_TRANSITION", "Only a completed ticket can be rated.", { from: cur.rows[0].status });
    }
    const ins = await c.query(
      `INSERT INTO ticket_feedback (ticket_id, customer_id, rating, comment) VALUES ($1, $2, $3, $4)
       ON CONFLICT (ticket_id) DO NOTHING RETURNING *`,
      [ticketId, customerId, rating, comment],
    );
    if (!ins.rowCount) throw duplicateFeedback();
    return toFeedback(ins.rows[0]);
  });
}

export const DEFAULT_RECALL_NOTE = "Customer re-called at counter";

/**
 * BR-14 (F-06): staff call a CALLED guest again. One transaction counts the recall, stamps the time and appends a
 * CALLED -> CALLED audit row; the conditional UPDATE makes any other status a 409 with nothing written.
 * C-25: a recall does not move called_at, so the 60 s window of BR-15 is not extended.
 */
export async function recallTicket(pool: Pool, actorId: number, ticketId: number, note: string) {
  return withTx(pool, async (c) => {
    const upd = await c.query(
      `UPDATE queue_tickets SET recall_count = recall_count + 1, last_recalled_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'CALLED'`,
      [ticketId],
    );
    if (!upd.rowCount) {
      const cur = await c.query("SELECT status FROM queue_tickets WHERE id = $1", [ticketId]);
      if (!cur.rowCount) throw notFound();
      throw invalidTransition(cur.rows[0].status, "CALLED");
    }
    const ins = await c.query(
      `WITH e AS (
         INSERT INTO ticket_events (ticket_id, actor_id, from_status, to_status, note)
         VALUES ($1, $2, 'CALLED', 'CALLED', $3) RETURNING *)
       SELECT e.*, u.full_name AS actor_name, u.role AS actor_role FROM e JOIN users u ON u.id = e.actor_id`,
      [ticketId, actorId, note],
    );
    return toEvent(ins.rows[0]);
  });
}

const logEvent = (c: pg.PoolClient, ticketId: number, actorId: number, from: TicketStatus | null, to: TicketStatus, note: string | null) =>
  c.query("INSERT INTO ticket_events (ticket_id, actor_id, from_status, to_status, note) VALUES ($1, $2, $3, $4, $5)", [
    ticketId, actorId, from, to, note,
  ]);

/**
 * FR-03 join (BR-01, BR-02, BR-07, NFR-06). Incrementing next_seq takes the category row lock,
 * so joins to one counter run one at a time; a refused join rolls back and consumes no number.
 */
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

/**
 * BR-10: the server picks the next WAITING ticket (restored first, then oldest); SKIP LOCKED lets parallel calls
 * take different tickets. Overdue calls are swept first, so a guest who did not come never holds up the counter.
 */
export async function callNext(pool: Pool, staffId: number, categoryId: number, counterName: string | null): Promise<number> {
  return withTx(pool, async (c) => {
    await sweepMissed(c);
    const next = await c.query(
      `SELECT id FROM queue_tickets WHERE category_id = $1 AND status = 'WAITING'
       ORDER BY ${CALL_ORDER} LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [categoryId],
    );
    if (!next.rowCount) throw queueEmpty();
    const id = next.rows[0].id as number;
    await c.query(
      `UPDATE queue_tickets SET status = 'CALLED', called_at = CURRENT_TIMESTAMP, counter_name = $2, assigned_staff_id = $3
       WHERE id = $1 AND status = 'WAITING'`,
      [id, counterName, staffId],
    );
    await logEvent(c, id, staffId, "WAITING", "CALLED", null);
    return id;
  });
}

const STAMP: Partial<Record<TicketStatus, string>> = {
  SERVING: "serving_started_at",
  COMPLETED: "completed_at",
  NO_SHOW: "no_show_at",
  CANCELLED: "cancelled_at",
};
const NOTE: Partial<Record<TicketStatus, string>> = {
  COMPLETED: "completion_summary",
  NO_SHOW: "no_show_note",
  CANCELLED: "cancel_reason",
};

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
    const sets = ["status = $2", `${STAMP[to]} = CURRENT_TIMESTAMP`];
    const params: unknown[] = [ticketId, to];
    if (NOTE[to]) sets.push(`${NOTE[to]} = $${params.push(note)}`);
    await c.query(`UPDATE queue_tickets SET ${sets.join(", ")} WHERE id = $1`, params);
    await logEvent(c, ticketId, actorId, from, to, note);
  });
}

/**
 * BR-16 (#28): staff put a MISSED guest who is back at the counter first in line, once, within 8 hours.
 * Callers sweep first, so a ticket past its window is already NO_SHOW and gets RESTORE_WINDOW_CLOSED.
 */
export async function restoreTicket(pool: Pool, actorId: number, ticketId: number): Promise<void> {
  await withTx(pool, async (c) => {
    const cur = await c.query(
      `SELECT status, missed_at, restore_count, missed_at <= now() - ${WINDOW} AS expired
       FROM queue_tickets WHERE id = $1 FOR UPDATE`,
      [ticketId],
    );
    if (!cur.rowCount) throw notFound();
    const { status, missed_at, restore_count, expired } = cur.rows[0];
    if (missed_at && restore_count === 0 && (expired || status === "NO_SHOW")) throw restoreWindowClosed();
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
