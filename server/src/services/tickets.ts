import type { Db } from "../db/pool.js";
import { CALL_GRACE_SECONDS, RESTORE_WINDOW_HOURS, type TicketStatus } from "../domain/tickets.js";

// ahead_count follows the call order of BR-10: restored tickets first, then by sequence number.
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
  recallCount: r.recall_count ?? 0,
  itemCount: r.item_count ?? 0,
  feedback: r.feedback_rating == null ? null : { rating: r.feedback_rating, comment: r.feedback_comment ?? null, createdAt: r.feedback_created_at },
  lastRecalledAt: r.last_recalled_at ?? null,
  callDeadline: r.status === "CALLED" && r.called_at ? addMs(r.called_at, CALL_GRACE_SECONDS * 1000) : null,
  restoreDeadline: r.status === "MISSED" && r.missed_at ? addMs(r.missed_at, RESTORE_WINDOW_HOURS * 3600_000) : null,
  aheadCount: r.ahead_count ?? null,
  estWaitMins: r.ahead_count == null ? null : r.ahead_count * r.est_mins_per_ticket, // C-19
});

export async function findTicket(db: Db, id: number) {
  const { rows } = await db.query(`${SELECT_TICKET} WHERE t.id = $1`, [id]);
  return rows[0] as TicketRow | undefined;
}

/** The API view of a ticket that is known to exist. */
export const ticketById = async (db: Db, id: number) => toTicket((await findTicket(db, id))!);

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
  return rows.map(toTicket);
}
