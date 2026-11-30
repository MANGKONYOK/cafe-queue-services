import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { categoryId, createCustomers, loginAs, makeTestApp, passwords, resetAndSeed, ticketRow } from "./helpers.js";

/**
 * F-08 (Sprint 3): Station Operational Analytics & Wait-Time Dashboard (FR-10, BR-09).
 * Contract: docs/sprints/sprint-3/f08-operational-analytics.md, TEST-37 (AC-31, AC-32, AC-33).
 */
const { app, pool } = makeTestApp();
let SB: number, EB: number, DL: number, RC: number;

beforeEach(async () => {
  await resetAndSeed(pool);
  [SB, EB, DL, RC] = await Promise.all(
    ["SLOW_BAR", "ESPRESSO_BAR", "DESSERT_LOUNGE", "ROASTERY_CONSULT"].map((c) => categoryId(pool, c)),
  );
});
afterAll(() => pool.end());

const as = (email: string, kind: keyof typeof passwords) => loginAs(app, email, passwords[kind]).then((r) => r.agent);
const join = async (agent: request.Agent, category: number) =>
  (await agent.post("/api/tickets").send({ categoryId: category, partySize: 2 })).body.ticket;

async function stampTimes(
  ticketId: number,
  times: { createdAt: string; calledAt?: string | null; servingStartedAt?: string | null; completedAt?: string | null },
) {
  await pool.query(
    `UPDATE queue_tickets
     SET created_at = $2::timestamptz,
         called_at = $3::timestamptz,
         serving_started_at = $4::timestamptz,
         completed_at = $5::timestamptz
     WHERE id = $1`,
    [ticketId, times.createdAt, times.calledAt ?? null, times.servingStartedAt ?? null, times.completedAt ?? null],
  );
}

/**
 * Seeds deterministic operational history across SLOW_BAR (5 tickets) and DESSERT_LOUNGE (1 ticket):
 * - SB-001 COMPLETED (2026-11-28 09:00Z, wait 10m, service 6m, rating 5)
 * - SB-002 COMPLETED (2026-11-28 09:30Z, wait 20m, service 12m, rating 4)
 * - SB-003 NO_SHOW   (2026-11-28 10:00Z, wait 6m)
 * - SB-004 CANCELLED (2026-11-28 10:15Z, never called)
 * - SB-005 CALLED overdue (created now-301s, called now-61s -> wait 4m, swept to MISSED on analytics read)
 * - DL-001 COMPLETED (2026-11-28 10:45Z, wait 8m, service 15m, rating 3)
 */
async function seedAnalyticsScenario() {
  const guests = await createCustomers(pool, 4);
  const g1 = await as("boom@omkoi.coffee", "customer");
  const g2 = await as("hongtae@omkoi.coffee", "customer");
  const g3 = await as(guests[0], "customer");
  const g4 = await as(guests[1], "customer");
  const g5 = await as(guests[2], "customer");
  const barista = await as("barista@omkoi.coffee", "staff");
  const dessert = await as("dessert@omkoi.coffee", "staff");

  const t1 = await join(g1, SB);
  await barista.post(`/api/categories/${SB}/call-next`).send({});
  await barista.post(`/api/tickets/${t1.id}/serve`).send({});
  await barista.post(`/api/tickets/${t1.id}/complete`).send({ completionSummary: "Served V60 Mae Tuen" });
  await g1.post(`/api/tickets/${t1.id}/feedback`).send({ rating: 5, comment: "Clean floral finish" });
  await stampTimes(t1.id, {
    createdAt: "2026-11-28T09:00:00Z",
    calledAt: "2026-11-28T09:10:00Z",
    servingStartedAt: "2026-11-28T09:11:00Z",
    completedAt: "2026-11-28T09:17:00Z",
  });

  const t2 = await join(g2, SB);
  await barista.post(`/api/categories/${SB}/call-next`).send({});
  await barista.post(`/api/tickets/${t2.id}/serve`).send({});
  await barista.post(`/api/tickets/${t2.id}/complete`).send({ completionSummary: "Served Syphon Gesha" });
  await g2.post(`/api/tickets/${t2.id}/feedback`).send({ rating: 4 });
  await stampTimes(t2.id, {
    createdAt: "2026-11-28T09:30:00Z",
    calledAt: "2026-11-28T09:50:00Z",
    servingStartedAt: "2026-11-28T09:52:00Z",
    completedAt: "2026-11-28T10:04:00Z",
  });

  const t3 = await join(g3, SB);
  await barista.post(`/api/categories/${SB}/call-next`).send({});
  await barista.post(`/api/tickets/${t3.id}/no-show`).send({ noShowNote: "Guest did not appear" });
  await stampTimes(t3.id, {
    createdAt: "2026-11-28T10:00:00Z",
    calledAt: "2026-11-28T10:06:00Z",
  });

  const t4 = await join(g4, SB);
  await g4.post(`/api/tickets/${t4.id}/cancel`).send({ cancelReason: "Changed plans" });
  await stampTimes(t4.id, { createdAt: "2026-11-28T10:15:00Z" });

  // Overdue CALLED ticket: analytics summary sweeps it to MISSED (activeCount = 1) with exact 4.0 min wait.
  const t5 = await join(g5, SB);
  await barista.post(`/api/categories/${SB}/call-next`).send({});
  await pool.query(
    `UPDATE queue_tickets SET created_at = now() - interval '301 seconds', called_at = now() - interval '61 seconds' WHERE id = $1`,
    [t5.id],
  );

  // Dessert Lounge completed ticket (out of barista@'s counter scope).
  const t6 = await join(g1, DL);
  await dessert.post(`/api/categories/${DL}/call-next`).send({});
  await dessert.post(`/api/tickets/${t6.id}/serve`).send({});
  await dessert.post(`/api/tickets/${t6.id}/complete`).send({ completionSummary: "Served Omkoi Pinecone" });
  await g1.post(`/api/tickets/${t6.id}/feedback`).send({ rating: 3 });
  await stampTimes(t6.id, {
    createdAt: "2026-11-28T10:45:00Z",
    calledAt: "2026-11-28T10:53:00Z",
    servingStartedAt: "2026-11-28T10:55:00Z",
    completedAt: "2026-11-28T11:10:00Z",
  });

  return { t5Id: t5.id };
}

describe("TEST-37 / AC-31, FR-10: accurate operational metrics aggregation", () => {
  it("returns exact station totals, per-counter breakdown and hourly throughput for ADMIN", async () => {
    const { t5Id } = await seedAnalyticsScenario();
    const admin = await as("admin@omkoi.coffee", "admin");

    const res = await admin.get("/api/analytics/summary");
    expect(res.status).toBe(200);
    expect(res.body.range).toEqual({ from: null, to: null });

    // Overdue CALLED ticket was swept to MISSED and counted as active.
    expect((await ticketRow(pool, t5Id)).status).toBe("MISSED");
    expect(res.body.station).toEqual({
      totalTickets: 6,
      completedCount: 3,
      noShowCount: 1,
      cancelledCount: 1,
      activeCount: 1,
      noShowRatePct: 25,
      avgWaitMins: 9.6,
      avgServiceMins: 11,
      avgRating: 4,
      ratingCount: 3,
    });

    expect(res.body.byCategory).toHaveLength(4);
    expect(res.body.byCategory[0]).toMatchObject({
      categoryId: SB,
      code: "SLOW_BAR",
      prefix: "SB",
      totalTickets: 5,
      completedCount: 2,
      noShowCount: 1,
      cancelledCount: 1,
      activeCount: 1,
      noShowRatePct: 33.3,
      avgWaitMins: 10,
      avgServiceMins: 9,
      avgRating: 4.5,
      ratingCount: 2,
    });
    expect(res.body.byCategory[1]).toMatchObject({
      categoryId: EB,
      code: "ESPRESSO_BAR",
      totalTickets: 0,
      noShowRatePct: 0,
      avgWaitMins: null,
      avgServiceMins: null,
      avgRating: null,
      ratingCount: 0,
    });
    expect(res.body.byCategory[2]).toMatchObject({
      categoryId: DL,
      code: "DESSERT_LOUNGE",
      totalTickets: 1,
      completedCount: 1,
      noShowRatePct: 0,
      avgWaitMins: 8,
      avgServiceMins: 15,
      avgRating: 3,
      ratingCount: 1,
    });
    expect(res.body.byCategory[3]).toMatchObject({
      categoryId: RC,
      code: "ROASTERY_CONSULT",
      totalTickets: 0,
    });

    // Filtering to 2026-11-28 excludes t5 (created today) and yields deterministic hourly buckets.
    const day = await admin.get("/api/analytics/summary?from=2026-11-28&to=2026-11-28");
    expect(day.status).toBe(200);
    expect(day.body.range).toEqual({ from: "2026-11-28", to: "2026-11-28" });
    expect(day.body.station.totalTickets).toBe(5);
    expect(day.body.hourlyThroughput).toEqual([
      { hour: 9, count: 2 },
      { hour: 10, count: 3 },
    ]);
  });
});

describe("TEST-37 / AC-32, BR-09: role and counter-scope enforcement", () => {
  it("denies anonymous callers (401) and customers (403)", async () => {
    const anon = await request(app).get("/api/analytics/summary");
    expect(anon.status).toBe(401);

    const boom = await as("boom@omkoi.coffee", "customer");
    const cust = await boom.get("/api/analytics/summary");
    expect(cust.status).toBe(403);
  });

  it("scopes STAFF strictly to assigned counters and returns zero-safe empty summary when unassigned", async () => {
    await seedAnalyticsScenario();
    const barista = await as("barista@omkoi.coffee", "staff");
    const res = await barista.get("/api/analytics/summary?from=2026-11-28&to=2026-11-28");
    expect(res.status).toBe(200);
    expect(res.body.byCategory.map((c: { code: string }) => c.code)).toEqual(["SLOW_BAR", "ESPRESSO_BAR"]);
    expect(res.body.station).toEqual({
      totalTickets: 4,
      completedCount: 2,
      noShowCount: 1,
      cancelledCount: 1,
      activeCount: 0,
      noShowRatePct: 33.3,
      avgWaitMins: 12,
      avgServiceMins: 9,
      avgRating: 4.5,
      ratingCount: 2,
    });
    expect(res.body.hourlyThroughput).toEqual([
      { hour: 9, count: 2 },
      { hour: 10, count: 2 },
    ]);

    // A STAFF user with zero assigned counters gets zeroed totals and empty arrays.
    await pool.query("DELETE FROM staff_counters WHERE staff_id = (SELECT id FROM users WHERE email = 'dessert@omkoi.coffee')");
    const dessert = await as("dessert@omkoi.coffee", "staff");
    const empty = await dessert.get("/api/analytics/summary");
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({
      range: { from: null, to: null },
      station: {
        totalTickets: 0,
        completedCount: 0,
        noShowCount: 0,
        cancelledCount: 0,
        activeCount: 0,
        noShowRatePct: 0,
        avgWaitMins: null,
        avgServiceMins: null,
        avgRating: null,
        ratingCount: 0,
      },
      byCategory: [],
      hourlyThroughput: [],
    });
  });
});

describe("TEST-37 / AC-33, FR-10: date filter validation and zero-safe empty window", () => {
  it("rejects malformed or inverted date ranges with 400 VALIDATION_ERROR", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");

    for (const q of [
      "from=not-a-date",
      "to=2026-02-31",
      "from=2026-12-10&to=2026-12-01",
      "from=2026-12-01T12:00:00Z&to=2026-12-01T08:00:00Z",
    ]) {
      const res = await admin.get(`/api/analytics/summary?${q}`);
      expect(res.status, q).toBe(400);
      expect(res.body.error.code, q).toBe("VALIDATION_ERROR");
    }
  });

  it("treats empty ?from=&to= as omitted, includes full end-of-day on YYYY-MM-DD, and stays zero-safe on empty windows", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");
    const boom = await as("boom@omkoi.coffee", "customer");
    const t = await join(boom, SB);
    await stampTimes(t.id, { createdAt: "2026-11-28T23:59:30Z" });

    const fullDay = await admin.get("/api/analytics/summary?from=2026-11-28&to=2026-11-28");
    expect(fullDay.status).toBe(200);
    expect(fullDay.body.station.totalTickets).toBe(1);

    const omitted = await admin.get("/api/analytics/summary?from=&to=");
    expect(omitted.status).toBe(200);
    expect(omitted.body.range).toEqual({ from: null, to: null });
    expect(omitted.body.station.totalTickets).toBe(1);

    const empty = await admin.get("/api/analytics/summary?from=2099-01-01&to=2099-01-02");
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({
      range: { from: "2099-01-01", to: "2099-01-02" },
      station: {
        totalTickets: 0,
        completedCount: 0,
        noShowCount: 0,
        cancelledCount: 0,
        activeCount: 0,
        noShowRatePct: 0,
        avgWaitMins: null,
        avgServiceMins: null,
        avgRating: null,
        ratingCount: 0,
      },
      hourlyThroughput: [],
    });
  });
});
