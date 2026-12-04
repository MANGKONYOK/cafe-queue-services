import type { Db } from "../db/pool.js";

/** BR-17: 5 failed sign-ins for one email within 15 minutes lock that email for 15 minutes. */
export const MAX_FAILED_SIGN_INS = 5;
export const SIGN_IN_WINDOW_MINUTES = 15;

/** Seconds until the email may try again; 0 when it is not locked. */
export async function lockedForSeconds(db: Db, email: string): Promise<number> {
  const { rows } = await db.query(
    "SELECT ceil(extract(epoch FROM locked_until - now()))::int AS s FROM login_attempts WHERE email = $1 AND locked_until > now()",
    [email],
  );
  return rows[0]?.s ?? 0;
}

/** Counts a failure inside the current window; the failure that reaches the limit starts the lock. */
export async function recordFailedSignIn(db: Db, email: string) {
  const { rows } = await db.query(
    `INSERT INTO login_attempts (email, failed_count, window_start) VALUES ($1, 1, now())
     ON CONFLICT (email) DO UPDATE SET
       failed_count = CASE WHEN login_attempts.window_start > now() - make_interval(mins => $2) THEN login_attempts.failed_count + 1 ELSE 1 END,
       window_start = CASE WHEN login_attempts.window_start > now() - make_interval(mins => $2) THEN login_attempts.window_start ELSE now() END
     RETURNING failed_count`,
    [email, SIGN_IN_WINDOW_MINUTES],
  );
  if (rows[0].failed_count >= MAX_FAILED_SIGN_INS) {
    await db.query(
      "UPDATE login_attempts SET locked_until = now() + make_interval(mins => $2), failed_count = 0, window_start = now() WHERE email = $1",
      [email, SIGN_IN_WINDOW_MINUTES],
    );
  }
}

export async function clearFailedSignIns(db: Db, email: string) {
  await db.query("DELETE FROM login_attempts WHERE email = $1", [email]);
}
