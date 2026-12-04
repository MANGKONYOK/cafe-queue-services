import bcrypt from "bcryptjs";
import { Router, type Request } from "express";
import { z } from "zod";
import type { Config } from "../config.js";
import type { Pool } from "../db/pool.js";
import { AppError, asyncHandler, tooManyAttempts } from "../errors.js";
import { requireAuth, toAuthUser } from "../middleware/auth.js";
import { publicUser } from "../services/access.js";
import { clearFailedSignIns, lockedForSeconds, recordFailedSignIn } from "../services/login-limit.js";
import { SESSION_COOKIE, clearCookieOptions } from "../session.js";
import { parse, text } from "../validation.js";

const loginBody = z.object({
  email: text("email").trim().toLowerCase().min(1, "Email is required.").max(120),
  password: text("password").min(1, "Password is required.").max(200),
});

// Compared against when the email is unknown, so both failures take the same time.
const DUMMY_HASH = bcrypt.hashSync("omkoi-timing-equaliser", 10);

const invalidCredentials = () => new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");

const regenerate = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
const save = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
const destroy = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.destroy((err) => (err ? reject(err) : resolve())));

export function authRouter(config: Config, pool: Pool) {
  const router = Router();

  router.post(
    "/login",
    asyncHandler(async (req, res) => {
      const { email, password } = parse(loginBody, req.body);
      const wait = await lockedForSeconds(pool, email);
      if (wait > 0) {
        res.set("Retry-After", String(wait));
        throw tooManyAttempts(wait);
      }

      const { rows } = await pool.query(
        "SELECT id, email, full_name, role, password_hash FROM users WHERE email = $1",
        [email],
      );
      const row = rows[0];
      const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
      if (!row || !ok) {
        await recordFailedSignIn(pool, email);
        throw invalidCredentials();
      }
      await clearFailedSignIns(pool, email);

      await regenerate(req); // new session id on every login (no fixation)
      req.session.userId = row.id;
      req.session.loginAt = Date.now();
      await save(req);
      res.json({ user: await publicUser(pool, toAuthUser(row)) });
    }),
  );

  router.get(
    "/me",
    requireAuth(pool),
    asyncHandler(async (req, res) => {
      res.json({ user: await publicUser(pool, req.user!) });
    }),
  );

  // I-18: no session check, so an expired or unknown session still gets its cookie cleared.
  router.post(
    "/logout",
    asyncHandler(async (req, res) => {
      await destroy(req);
      res.clearCookie(SESSION_COOKIE, clearCookieOptions(config));
      res.json({ status: "logged_out" });
    }),
  );

  return router;
}
