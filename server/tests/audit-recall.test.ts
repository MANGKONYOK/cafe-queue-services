import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { categoryId, eventsOf, loginAs, makeTestApp, passwords, resetAndSeed, ticketRow } from "./helpers.js";

/**
 * F-06 (Sprint 2): audit trail read API and barista recall (FR-09, BR-14).
 * Contract: docs/sprints/sprint-2/f06-audit-trail-and-recall.md, TEST-30 to TEST-32.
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
const callNext = (agent: request.Agent, category: number) =>
  agent.post(`/api/categories/${category}/call-next`).send({ counterName: "Slow Bar 1" });

describe("TEST-30 / AC-25, FR-09: the audit trail is chronological and names the actor", () => {
  it("returns the four lifecycle events to the owner and to the assigned barista", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t = await join(boom, SB);
    await callNext(barista, SB);
    await barista.post(`/api/tickets/${t.id}/serve`).send({});
    await barista.post(`/api/tickets/${t.id}/complete`).send({ completionSummary: "Served V60 Mae Tuen" });

    for (const agent of [boom, barista]) {
      const res = await agent.get(`/api/tickets/${t.id}/events`);
      expect(res.status).toBe(200);
      const events = res.body.events;
      expect(events.map((e: any) => [e.fromStatus, e.toStatus])).toEqual([
        [null, "WAITING"], ["WAITING", "CALLED"], ["CALLED", "SERVING"], ["SERVING", "COMPLETED"],
      ]);
      expect(events.map((e: any) => e.id)).toEqual([...events.map((e: any) => e.id)].sort((a, b) => a - b));
      expect(events[0]).toMatchObject({ ticketId: t.id, actorName: "Boom", actorRole: "CUSTOMER" });
      expect(events[1]).toMatchObject({ ticketId: t.id, actorRole: "STAFF" });
      expect(events[1].actorName).toBeTruthy();
      expect(events[3].note).toBe("Served V60 Mae Tuen");
      expect(events[3].createdAt).toBeTruthy();
      // The response matches the stored rows one to one.
      expect(events.map((e: any) => e.id)).toEqual((await eventsOf(pool, t.id)).map((r) => r.id));
    }
  });

  it("answers 401 without a session", async () => {
    expect((await request(app).get("/api/tickets/1/events")).status).toBe(401);
    expect((await request(app).post("/api/tickets/1/recall").send({})).status).toBe(401);
  });
});

describe("TEST-31 / AC-26, BR-14: recall counts, logs an event and only works while CALLED", () => {
  it("recalls twice (default note, then 200 characters), refuses 201 characters and non-CALLED tickets", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const hongtae = await as("hongtae@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const sb = await join(boom, SB);
    const eb = await join(boom, EB); // stays WAITING
    const sb2 = await join(hongtae, SB);
    await callNext(barista, SB);

    const first = await barista.post(`/api/tickets/${sb.id}/recall`).send({});
    expect(first.status).toBe(200);
    expect(first.body.ticket).toMatchObject({ id: sb.id, status: "CALLED", recallCount: 1 });
    expect(first.body.ticket.lastRecalledAt).toBeTruthy();
    expect(first.body.event).toMatchObject({
      ticketId: sb.id, fromStatus: "CALLED", toStatus: "CALLED", note: "Customer re-called at counter", actorRole: "STAFF",
    });

    const note200 = "x".repeat(200);
    const second = await barista.post(`/api/tickets/${sb.id}/recall`).send({ note: note200 });
    expect(second.status).toBe(200);
    expect(second.body.ticket.recallCount).toBe(2);
    expect(second.body.event.note).toBe(note200);

    const tooLong = await barista.post(`/api/tickets/${sb.id}/recall`).send({ note: "x".repeat(201) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe("VALIDATION_ERROR");

    // Persisted: counter, timestamp and exactly two CALLED -> CALLED rows.
    const row = await ticketRow(pool, sb.id);
    expect(row.recall_count).toBe(2);
    expect(row.last_recalled_at).toBeTruthy();
    const recalls = (await eventsOf(pool, sb.id)).filter((e) => e.from_status === "CALLED" && e.to_status === "CALLED");
    expect(recalls).toHaveLength(2);

    // State gate: WAITING, SERVING and COMPLETED tickets cannot be recalled.
    const waiting = await barista.post(`/api/tickets/${eb.id}/recall`).send({});
    expect(waiting.status).toBe(409);
    expect(waiting.body.error.code).toBe("INVALID_STATE_TRANSITION");
    await barista.post(`/api/tickets/${sb.id}/serve`).send({});
    expect((await barista.post(`/api/tickets/${sb.id}/recall`).send({})).status).toBe(409);
    await barista.post(`/api/tickets/${sb.id}/complete`).send({ completionSummary: "Served V60 Mae Tuen" });
    expect((await barista.post(`/api/tickets/${sb.id}/recall`).send({})).status).toBe(409);
    expect((await barista.post(`/api/tickets/${sb2.id}/recall`).send({})).status).toBe(409);
    expect((await ticketRow(pool, sb.id)).recall_count).toBe(2);
    expect((await ticketRow(pool, eb.id)).recall_count).toBe(0);
  });

  it("includes recallCount and lastRecalledAt on every ticket response", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const t = await join(boom, SB);
    const mine = (await boom.get("/api/tickets/my")).body.tickets[0];
    expect(mine).toMatchObject({ id: t.id, recallCount: 0, lastRecalledAt: null });
  });

  it("C-25: a recall does not extend the 60 s call window (BR-15)", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t = await join(boom, SB);
    await callNext(barista, SB);
    expect((await barista.post(`/api/tickets/${t.id}/recall`).send({})).status).toBe(200);
    await pool.query("UPDATE queue_tickets SET called_at = now() - make_interval(secs => 61) WHERE id = $1", [t.id]);
    expect((await boom.get(`/api/tickets/${t.id}`)).body.ticket.status).toBe("MISSED");
    expect((await barista.post(`/api/tickets/${t.id}/recall`).send({})).status).toBe(409);
  });
});

describe("TEST-32 / AC-27, BR-06, BR-09: audit trail and recall stay inside ownership and counter scope", () => {
  it("refuses a foreign customer, the owner's recall and a barista of another counter; nothing is written", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const hongtae = await as("hongtae@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff"); // SB and EB only
    const dessert = await as("dessert@omkoi.coffee", "staff");
    const t = await join(hongtae, DL);
    expect((await callNext(dessert, DL)).status).toBe(200);
    const before = (await eventsOf(pool, t.id)).length;

    expect((await boom.get(`/api/tickets/${t.id}/events`)).status).toBe(403);
    expect((await boom.post(`/api/tickets/${t.id}/recall`).send({})).status).toBe(403);
    expect((await hongtae.post(`/api/tickets/${t.id}/recall`).send({})).status).toBe(403);
    expect((await barista.get(`/api/tickets/${t.id}/events`)).status).toBe(403);
    expect((await barista.post(`/api/tickets/${t.id}/recall`).send({})).status).toBe(403);

    expect((await ticketRow(pool, t.id)).recall_count).toBe(0);
    expect(await eventsOf(pool, t.id)).toHaveLength(before);

    // The owner may read the trail; the assigned staff member and the admin may recall.
    expect((await hongtae.get(`/api/tickets/${t.id}/events`)).status).toBe(200);
    expect((await dessert.post(`/api/tickets/${t.id}/recall`).send({})).status).toBe(200);
    const admin = await as("admin@omkoi.coffee", "admin");
    expect((await admin.post(`/api/tickets/${t.id}/recall`).send({})).status).toBe(200);
  });
});
