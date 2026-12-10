import type { Db } from "../db/pool.js";

/** BR-17: 5 failed sign-ins for one email within 15 minutes lock that email for 15 minutes. */
export const MAX_FAILED_SIGN_INS = 5;
export const SIGN_IN_WINDOW_MINUTES = 15;

const LOCK = `make_interval(mins => ${SIGN_IN_WINDOW_MINUTES})`;

/** N-01: counts this attempt before the password is checked, in one statement, so parallel attempts cannot pass the limit together. */
export async function reserveSignIn(db: Db, email: string): Promise<{ wait: number; count: number }> {
  const { rows } = await db.query(
    `INSERT INTO login_attempts (email, failed_count, window_start) VALUES ($1, 1, now())
     ON CONFLICT (email) DO UPDATE SET
       failed_count = CASE WHEN login_attempts.locked_until > now() THEN login_attempts.failed_count
                           WHEN login_attempts.window_start > now() - ${LOCK} THEN login_attempts.failed_count + 1 ELSE 1 END,
       window_start = CASE WHEN login_attempts.locked_until > now() OR login_attempts.window_start > now() - ${LOCK}
                           THEN login_attempts.window_start ELSE now() END
     RETURNING failed_count, coalesce(ceil(extract(epoch FROM locked_until - now())), 0)::int AS wait`,
    [email],
  );
  const { failed_count: count, wait } = rows[0];
  if (wait > 0) return { wait, count };
  if (count > MAX_FAILED_SIGN_INS) return { wait: await lock(db, email), count };
  return { wait: 0, count };
}

/** A checked attempt failed; the one that reaches the limit starts the lock. */
export async function failedSignIn(db: Db, email: string, count: number) {
  if (count >= MAX_FAILED_SIGN_INS) await lock(db, email);
}

async function lock(db: Db, email: string): Promise<number> {
  // R3-01: an upsert, so the lock is stored even if a concurrent success just deleted the row; an active lock is not extended.
  await db.query(
    `INSERT INTO login_attempts (email, failed_count, window_start, locked_until) VALUES ($1, 0, now(), now() + ${LOCK})
     ON CONFLICT (email) DO UPDATE SET locked_until = EXCLUDED.locked_until, failed_count = 0, window_start = now()
     WHERE login_attempts.locked_until IS NULL OR login_attempts.locked_until <= now()`,
    [email],
  );
  return SIGN_IN_WINDOW_MINUTES * 60;
}

/** A successful sign-in clears the counts, but never an active lock set by parallel attempts (R2-01). */
export async function clearFailedSignIns(db: Db, email: string) {
  await db.query("DELETE FROM login_attempts WHERE email = $1 AND (locked_until IS NULL OR locked_until <= now())", [email]);
}
