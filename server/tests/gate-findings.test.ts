import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { clearFailedSignIns, failedSignIn } from "../src/services/login-limit.js";
import { callNext, categoryId, join, makeTestApp, passwords, resetAndSeed, signInAs } from "./helpers.js";

// Issue #55: tester gate run 1 (6 Dec, 570ab02) findings N-01 and N-04.
const { app, pool } = makeTestApp();
const as = signInAs(app);

beforeEach(() => resetAndSeed(pool));
afterAll(() => pool.end());

const login = (email: string, password: string) => request(app).post("/api/auth/login").send({ email, password });
const tally = (statuses: number[]) => statuses.reduce<Record<number, number>>((t, s) => ({ ...t, [s]: (t[s] ?? 0) + 1 }), {});

describe("TEST-66 / N-01, BR-17: parallel sign-ins cannot pass the 5-failure limit", () => {
  it("checks at most 5 of 40 parallel wrong passwords, then refuses the right one", async () => {
    const burst = await Promise.all(Array.from({ length: 40 }, () => login("hongtae@omkoi.coffee", "wrong-password")));
    const counts = tally(burst.map((r) => r.status));
    expect(counts[401] ?? 0).toBeLessThanOrEqual(5);
    expect(counts[429]).toBeGreaterThanOrEqual(35);
    expect(Object.keys(counts).sort()).toEqual(["401", "429"]);
    const right = await login("hongtae@omkoi.coffee", passwords.customer);
    expect(right.status).toBe(429);
  });

  it("lets a right password inside a burst sign in only while fewer than 5 attempts were checked", async () => {
    const burst = await Promise.all([
      ...Array.from({ length: 39 }, () => login("hongtae@omkoi.coffee", "wrong-password")),
      login("hongtae@omkoi.coffee", passwords.customer),
    ]);
    const checked = burst.filter((r) => r.status === 401 || r.status === 200).length;
    expect(checked).toBeLessThanOrEqual(5);
  });
});

describe("TEST-67 / N-04, BR-04, BR-16: restoring a ticket marked no-show is an illegal transition", () => {
  it("answers 409 INVALID_STATE_TRANSITION, not RESTORE_WINDOW_CLOSED, a minute after the miss", async () => {
    const SB = await categoryId(pool, "SLOW_BAR");
    const t = await join(await as("boom@omkoi.coffee", "customer"), SB);
    const barista = await as("barista@omkoi.coffee", "staff");
    await callNext(barista, SB);
    await pool.query("UPDATE queue_tickets SET called_at = now() - interval '2 minutes' WHERE id = $1", [t.id]);
    expect((await barista.get(`/api/tickets/${t.id}`)).body.ticket.status).toBe("MISSED");
    expect((await barista.post(`/api/tickets/${t.id}/no-show`).send({ noShowNote: "Left the cafe" })).status).toBe(200);
    const res = await barista.post(`/api/tickets/${t.id}/restore`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVALID_STATE_TRANSITION");
  });
});

describe("TEST-69 / R2-01, BR-17: a successful sign-in does not clear a lock that is still active", () => {
  it("keeps the lock when a sign-in that started before the lock succeeds", async () => {
    await pool.query("INSERT INTO login_attempts (email, failed_count, window_start, locked_until) VALUES ('hongtae@omkoi.coffee', 0, now(), now() + interval '15 minutes')");
    await clearFailedSignIns(pool, "hongtae@omkoi.coffee");
    const { rows } = await pool.query("SELECT locked_until > now() AS locked FROM login_attempts WHERE email = 'hongtae@omkoi.coffee'");
    expect(rows[0]?.locked).toBe(true);
  });

  it("still clears the counts of an email that is not locked", async () => {
    await pool.query("INSERT INTO login_attempts (email, failed_count, window_start) VALUES ('hongtae@omkoi.coffee', 3, now())");
    await clearFailedSignIns(pool, "hongtae@omkoi.coffee");
    expect((await pool.query("SELECT count(*)::int AS n FROM login_attempts")).rows[0].n).toBe(0);
  });
});

describe("TEST-71 / R3-01, BR-17: the lock is stored even when a success removed the row mid-burst", () => {
  it("writes the lock for the 5th failure after a concurrent success deleted the counts", async () => {
    await pool.query("INSERT INTO login_attempts (email, failed_count, window_start) VALUES ('hongtae@omkoi.coffee', 5, now())");
    await clearFailedSignIns(pool, "hongtae@omkoi.coffee");
    await failedSignIn(pool, "hongtae@omkoi.coffee", 5);
    const { rows } = await pool.query("SELECT locked_until > now() AS locked FROM login_attempts WHERE email = 'hongtae@omkoi.coffee'");
    expect(rows[0]?.locked).toBe(true);
    expect((await login("hongtae@omkoi.coffee", "wrong-password")).status).toBe(429);
  });

  it("does not extend a lock that is already active", async () => {
    await pool.query("INSERT INTO login_attempts (email, failed_count, window_start, locked_until) VALUES ('hongtae@omkoi.coffee', 0, now(), now() + interval '5 minutes')");
    await failedSignIn(pool, "hongtae@omkoi.coffee", 5);
    const { rows } = await pool.query("SELECT locked_until < now() + interval '6 minutes' AS same FROM login_attempts WHERE email = 'hongtae@omkoi.coffee'");
    expect(rows[0].same).toBe(true);
  });
});
