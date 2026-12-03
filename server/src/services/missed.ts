import type { Db } from "../db/pool.js";
import { CALL_GRACE_SECONDS, RESTORE_WINDOW_HOURS } from "../domain/tickets.js";

const GRACE = `make_interval(secs => ${CALL_GRACE_SECONDS})`;
export const RESTORE_WINDOW = `make_interval(hours => ${RESTORE_WINDOW_HOURS})`;

const NOTE_MISSED = `Not at the counter within ${CALL_GRACE_SECONDS} seconds of the call.`;
const NOTE_MISSED_AGAIN = "Missed again after a restore.";
const NOTE_EXPIRED = `Not restored within ${RESTORE_WINDOW_HOURS} hours.`;

// BR-15 / BR-16: Cloud Run has no timer, so every queue request applies overdue deadlines first, at their real time.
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
       UPDATE queue_tickets SET status = 'NO_SHOW', no_show_at = missed_at + ${RESTORE_WINDOW}, no_show_note = $1
       WHERE status = 'MISSED' AND missed_at <= now() - ${RESTORE_WINDOW}
       RETURNING id, COALESCE(assigned_staff_id, customer_id) AS actor_id)
     INSERT INTO ticket_events (ticket_id, actor_id, from_status, to_status, note)
     SELECT id, actor_id, 'MISSED', 'NO_SHOW', $1 FROM expired`,
    [NOTE_EXPIRED],
  );
}
