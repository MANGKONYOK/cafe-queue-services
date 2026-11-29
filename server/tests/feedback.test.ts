import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { categoryId, loginAs, makeTestApp, passwords, resetAndSeed } from "./helpers.js";

/**
 * F-07 (Sprint 3): post-service tasting rating (FR-10, BR-08).
 * Contract: docs/sprints/sprint-3/f07-customer-tasting-rating.md, TEST-34 and TEST-35.
 */
const { app, pool } = makeTestApp();
let SB: number, EB: number, DL: number;

beforeEach(async () => {
  await resetAndSeed(pool);
  [SB, EB, DL] = await Promise.all(["SLOW_BAR", "ESPRESSO_BAR", "DESSERT_LOUNGE"].map((c) => categoryId(pool, c)));
});
afterAll(() => pool.end());

const as = (email: string, kind: keyof typeof passwords) => loginAs(app, email, passwords[kind]).then((r) => r.agent);
const join = async (agent: request.Agent, category: number) =>
  (await agent.post("/api/tickets").send({ categoryId: category, partySize: 2 })).body.ticket;
/** Joins, then staff call, serve and complete the ticket. */
async function completed(customer: request.Agent, staff: request.Agent, category: number) {
  const t = await join(customer, category);
  await staff.post(`/api/categories/${category}/call-next`).send({});
  await staff.post(`/api/tickets/${t.id}/serve`).send({});
  const done = await staff.post(`/api/tickets/${t.id}/complete`).send({ completionSummary: "Served V60 Mae Tuen" });
  expect(done.body.ticket.status).toBe("COMPLETED");
  return t;
}
const feedbackRows = async (ticketId: number) =>
  (await pool.query("SELECT * FROM ticket_feedback WHERE ticket_id = $1", [ticketId])).rows;

describe("TEST-34 / AC-28, FR-10, BR-08: the owner rates a completed ticket", () => {
  it("stores the rating and returns it on /feedback and on /tickets/my", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t = await completed(boom, barista, SB);

    expect((await boom.get(`/api/tickets/${t.id}/feedback`)).body).toEqual({ feedback: null });

    const res = await boom.post(`/api/tickets/${t.id}/feedback`).send({ rating: 5, comment: "  Clean floral finish  " });
    expect(res.status).toBe(201);
    expect(res.body.feedback).toMatchObject({ ticketId: t.id, rating: 5, comment: "Clean floral finish" });
    expect(res.body.feedback.customerId).toBe((await boom.get("/api/auth/me")).body.user.id);
    expect(res.body.feedback.createdAt).toBeTruthy();

    const rows = await feedbackRows(t.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ rating: 5, comment: "Clean floral finish" });

    expect((await boom.get(`/api/tickets/${t.id}/feedback`)).body.feedback).toMatchObject({ rating: 5, comment: "Clean floral finish" });
    const mine = (await boom.get("/api/tickets/my")).body.tickets.find((x: any) => x.id === t.id);
    expect(mine.feedback).toMatchObject({ rating: 5, comment: "Clean floral finish" });
    // The counter's staff see it on the queue list and may read it.
    const listed = (await barista.get(`/api/tickets?categoryId=${SB}&status=COMPLETED`)).body.tickets[0];
    expect(listed.feedback.rating).toBe(5);
    expect((await barista.get(`/api/tickets/${t.id}/feedback`)).status).toBe(200);
  });

  it("returns feedback: null on tickets that are not rated", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    await join(boom, SB);
    expect((await boom.get("/api/tickets/my")).body.tickets[0].feedback).toBeNull();
  });
});

describe("TEST-35 / AC-29, BR-08: completed only, once only, rating 1 to 5", () => {
  it("refuses WAITING and CANCELLED tickets and a second rating", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const rated = await completed(boom, barista, SB);
    const waiting = await join(boom, EB);

    const w = await boom.post(`/api/tickets/${waiting.id}/feedback`).send({ rating: 4 });
    expect(w.status).toBe(409);
    expect(w.body.error.code).toBe("INVALID_STATE_TRANSITION");
    await boom.post(`/api/tickets/${waiting.id}/cancel`).send({ cancelReason: "Changed plans" });
    expect((await boom.post(`/api/tickets/${waiting.id}/feedback`).send({ rating: 4 })).status).toBe(409);
    expect(await feedbackRows(waiting.id)).toHaveLength(0);

    expect((await boom.post(`/api/tickets/${rated.id}/feedback`).send({ rating: 4 })).status).toBe(201);
    const again = await boom.post(`/api/tickets/${rated.id}/feedback`).send({ rating: 1 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("DUPLICATE_FEEDBACK");
    const rows = await feedbackRows(rated.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].rating).toBe(4);
  });

  it("keeps one row when two ratings arrive at the same time", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t = await completed(boom, barista, SB);
    const results = await Promise.all([1, 2].map((r) => boom.post(`/api/tickets/${t.id}/feedback`).send({ rating: r })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await feedbackRows(t.id)).toHaveLength(1);
  });

  it("validates the boundaries: 0, 6, 3.5, '5' and 501 characters are 400; 1 with 500 characters is 201", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t = await completed(boom, barista, SB);
    for (const body of [{ rating: 0 }, { rating: 6 }, { rating: -1 }, { rating: 3.5 }, { rating: "5" }, {}, { rating: 5, comment: "x".repeat(501) }]) {
      const res = await boom.post(`/api/tickets/${t.id}/feedback`).send(body);
      expect(res.status, JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await feedbackRows(t.id)).toHaveLength(0);
    const ok = await boom.post(`/api/tickets/${t.id}/feedback`).send({ rating: 1, comment: "x".repeat(500) });
    expect(ok.status).toBe(201);
    expect(ok.body.feedback.rating).toBe(1);

    const t2 = await completed(boom, barista, EB);
    const blank = await boom.post(`/api/tickets/${t2.id}/feedback`).send({ rating: 5, comment: "   " });
    expect(blank.status).toBe(201);
    expect(blank.body.feedback.comment).toBeNull();
  });
});

describe("TEST-35 / AC-30, BR-06, BR-09: only the owner rates; staff outside the counter cannot read", () => {
  it("refuses another customer, staff, admin and an unassigned barista; nothing is stored", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const hongtae = await as("hongtae@omkoi.coffee", "customer");
    const dessert = await as("dessert@omkoi.coffee", "staff");
    const barista = await as("barista@omkoi.coffee", "staff"); // SB and EB only
    const admin = await as("admin@omkoi.coffee", "admin");
    const t = await completed(hongtae, dessert, DL);

    expect((await boom.get(`/api/tickets/${t.id}/feedback`)).status).toBe(403);
    expect((await boom.post(`/api/tickets/${t.id}/feedback`).send({ rating: 1 })).status).toBe(403);
    expect((await dessert.post(`/api/tickets/${t.id}/feedback`).send({ rating: 5 })).status).toBe(403);
    expect((await admin.post(`/api/tickets/${t.id}/feedback`).send({ rating: 5 })).status).toBe(403);
    expect((await barista.get(`/api/tickets/${t.id}/feedback`)).status).toBe(403);
    expect((await request(app).post(`/api/tickets/${t.id}/feedback`).send({ rating: 5 })).status).toBe(401);
    expect(await feedbackRows(t.id)).toHaveLength(0);

    expect((await hongtae.post(`/api/tickets/${t.id}/feedback`).send({ rating: 5 })).status).toBe(201);
    expect((await dessert.get(`/api/tickets/${t.id}/feedback`)).body.feedback.rating).toBe(5);
    expect((await admin.get(`/api/tickets/${t.id}/feedback`)).status).toBe(200);
  });
});
