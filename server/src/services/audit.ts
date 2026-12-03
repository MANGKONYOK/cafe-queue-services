import type { Db, Pool } from "../db/pool.js";
import { withTx } from "../db/tx.js";
import { invalidTransition, notFound } from "../errors.js";

export const DEFAULT_RECALL_NOTE = "Customer re-called at counter";

/** FR-09 (F-06): one audit row with the actor's name and role. */
const toEvent = (e: Record<string, any>) => ({
  id: e.id, ticketId: e.ticket_id, fromStatus: e.from_status, toStatus: e.to_status, note: e.note,
  actorId: e.actor_id, actorName: e.actor_name, actorRole: e.actor_role, createdAt: e.created_at,
});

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

// BR-14: count the recall and log CALLED -> CALLED in one step; called_at is kept, so BR-15's 60 s is not extended (C-25).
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
