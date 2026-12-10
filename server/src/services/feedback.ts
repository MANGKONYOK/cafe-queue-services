import type { Db, Pool } from "../db/pool.js";
import { withTx } from "../db/tx.js";
import { AppError, duplicateFeedback, notFound } from "../errors.js";

const toFeedback = (f: Record<string, any>) => ({
  id: f.id, ticketId: f.ticket_id, customerId: f.customer_id, rating: f.rating, comment: f.comment, createdAt: f.created_at,
});

/** F-07: the rating of a ticket, or null. */
export async function findFeedback(db: Db, ticketId: number) {
  const { rows } = await db.query("SELECT * FROM ticket_feedback WHERE ticket_id = $1", [ticketId]);
  return rows[0] ? toFeedback(rows[0]) : null;
}

// BR-08: one rating per COMPLETED ticket; the row lock orders parallel posts and UNIQUE (ticket_id) is the backstop.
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
