import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { categoryId, createCustomers, eventsOf, loginAs, makeTestApp, passwords, resetAndSeed, ticketRow } from "./helpers.js";

/**
 * Issue #28 (minor-docs 3.6): missed ticket and recovery.
 * BR-15: a CALLED ticket with no Start serving within 60 s becomes MISSED (applied lazily on the next request).
 * BR-16: assigned staff/admin restore a MISSED ticket once, within 8 h, to the front of the queue.
 * The clock is moved by rewriting called_at / missed_at, so no test waits for real time.
 */
const { app, pool } = makeTestApp();
let SB: number;

beforeEach(async () => {
  await resetAndSeed(pool);
  await pool.query("UPDATE service_categories SET is_open = (code <> 'ROASTERY_CONSULT')");
  SB = await categoryId(pool, "SLOW_BAR");
});
afterAll(() => pool.end());

const as = (email: string, kind: keyof typeof passwords) => loginAs(app, email, passwords[kind]).then((r) => r.agent);
const join = async (agent: request.Agent, category = SB) =>
  (await agent.post("/api/tickets").send({ categoryId: category, partySize: 2 })).body.ticket;
const callNext = (agent: request.Agent, category = SB) => agent.post(`/api/categories/${category}/call-next`).send({});
/** Moves the call back in time, as if `secs` seconds had passed since Call next. */
const calledSecondsAgo = (id: number, secs: number) =>
  pool.query(`UPDATE queue_tickets SET called_at = now() - make_interval(secs => $2) WHERE id = $1`, [id, secs]);
const missedSecondsAgo = (id: number, secs: number) =>
  pool.query(`UPDATE queue_tickets SET missed_at = now() - make_interval(secs => $2) WHERE id = $1`, [id, secs]);

/** Two guests in Slow Bar: SB-001 (boom) and SB-002 (hongtae), plus the barista. */
async function slowBarQueue() {
  const boom = await as("boom@omkoi.coffee", "customer");
  const hongtae = await as("hongtae@omkoi.coffee", "customer");
  const t1 = await join(boom);
  const t2 = await join(hongtae);
  const barista = await as("barista@omkoi.coffee", "staff");
  return { boom, hongtae, barista, t1, t2 };
}

describe("AC-M1 / BR-15: a called guest who does not arrive within 60 s is MISSED", () => {
  it("stays CALLED at 59 s and becomes MISSED at 61 s with missedAt = calledAt + 60 s and one event", async () => {
    const { boom, barista, t1 } = await slowBarQueue();
    expect((await callNext(barista)).body.ticket).toMatchObject({ id: t1.id, status: "CALLED" });
    const staffId = (await barista.get("/api/auth/me")).body.user.id;

    await calledSecondsAgo(t1.id, 59);
    const early = (await boom.get(`/api/tickets/${t1.id}`)).body.ticket;
    expect(early.status).toBe("CALLED");
    expect(early.callDeadline).toBeTruthy();

    await calledSecondsAgo(t1.id, 61);
    const res = await boom.get(`/api/tickets/${t1.id}`);
    expect(res.status).toBe(200);
    const late = res.body.ticket;
    expect(late.status).toBe("MISSED");
    expect(new Date(late.missedAt).getTime() - new Date(late.calledAt).getTime()).toBe(60_000);
    expect(new Date(late.restoreDeadline).getTime() - new Date(late.missedAt).getTime()).toBe(8 * 3600_000);

    const events = await eventsOf(pool, t1.id);
    expect(events.map((e) => [e.from_status, e.to_status])).toEqual([[null, "WAITING"], ["WAITING", "CALLED"], ["CALLED", "MISSED"]]);
    expect(events[2].actor_id).toBe(staffId);

    // A second read does not log the move again.
    await boom.get(`/api/tickets/${t1.id}`);
    expect(await eventsOf(pool, t1.id)).toHaveLength(3);
  });

  it("does not let staff start serving a ticket whose 60 s have passed", async () => {
    const { barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    const res = await barista.post(`/api/tickets/${t1.id}/serve`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVALID_STATE_TRANSITION");
    expect((await ticketRow(pool, t1.id)).status).toBe("MISSED");
  });
});

describe("AC-M2 / BR-10: the queue moves past a missed guest", () => {
  it("calls SB-002 next, and the missed ticket is out of the waiting count", async () => {
    const { barista, t1, t2 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);

    const next = await callNext(barista);
    expect(next.status).toBe(200);
    expect(next.body.ticket).toMatchObject({ id: t2.id, status: "CALLED" });
    expect((await ticketRow(pool, t1.id)).status).toBe("MISSED");

    const sb = (await barista.get("/api/categories")).body.categories.find((c: { id: number }) => c.id === SB);
    expect(sb.waitingCount).toBe(0);
    const active = (await barista.get(`/api/tickets?categoryId=${SB}&status=ACTIVE`)).body.tickets;
    expect(active.map((t: { ticketCode: string; status: string }) => [t.ticketCode, t.status])).toEqual([
      ["SB-001", "MISSED"], ["SB-002", "CALLED"],
    ]);
  });
});

describe("AC-M3 / BR-16, BR-10: staff restore puts the guest first in line", () => {
  it("restores SB-001 to WAITING ahead of SB-003 and the next call takes it", async () => {
    const { barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    await callNext(barista); // SB-002 called
    const [email] = await createCustomers(pool, 1);
    const t3 = await join(await loginAs(app, email, passwords.customer).then((r) => r.agent));
    expect(t3).toMatchObject({ ticketCode: "SB-003", status: "WAITING" });

    const restored = await barista.post(`/api/tickets/${t1.id}/restore`).send({});
    expect(restored.status).toBe(200);
    expect(restored.body.ticket).toMatchObject({ id: t1.id, status: "WAITING", restoreCount: 1, aheadCount: 0 });
    expect(restored.body.ticket.restoredAt).toBeTruthy();

    const events = await eventsOf(pool, t1.id);
    expect(events.at(-1)).toMatchObject({ from_status: "MISSED", to_status: "WAITING" });

    const again = await callNext(barista);
    expect(again.body.ticket).toMatchObject({ id: t1.id, status: "CALLED" });
  });

  it("puts a restored ticket ahead of guests who joined earlier and are still waiting", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const hongtae = await as("hongtae@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t1 = await join(boom);
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    const t2 = await join(hongtae); // SB-002 waiting, joined after the miss
    await barista.post(`/api/tickets/${t1.id}/restore`).send({});

    const waiting = (await hongtae.get(`/api/tickets/${t2.id}`)).body.ticket;
    expect(waiting.aheadCount).toBe(1);
    expect((await callNext(barista)).body.ticket.id).toBe(t1.id);
  });

  it("refuses restore from the customer and from staff not assigned to the counter", async () => {
    const { boom, barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    const dessert = await as("dessert@omkoi.coffee", "staff");
    expect((await boom.post(`/api/tickets/${t1.id}/restore`).send({})).status).toBe(403);
    expect((await dessert.post(`/api/tickets/${t1.id}/restore`).send({})).status).toBe(403);
    expect((await ticketRow(pool, t1.id)).status).toBe("MISSED");
    const admin = await as("admin@omkoi.coffee", "admin");
    expect((await admin.post(`/api/tickets/${t1.id}/restore`).send({})).status).toBe(200);
  });

  it("refuses restore on a ticket that is not MISSED", async () => {
    const { barista, t1 } = await slowBarQueue();
    const res = await barista.post(`/api/tickets/${t1.id}/restore`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVALID_STATE_TRANSITION");
  });
});

describe("AC-M4 / BR-16: the restore window is 8 hours", () => {
  it("restores at 7 h 59 m", async () => {
    const { barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    await barista.get(`/api/tickets/${t1.id}`);
    await missedSecondsAgo(t1.id, 8 * 3600 - 60);
    expect((await barista.post(`/api/tickets/${t1.id}/restore`).send({})).status).toBe(200);
  });

  it("after 8 h: 409 RESTORE_WINDOW_CLOSED, the ticket is NO_SHOW, and the guest can join again", async () => {
    const { boom, barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    await barista.get(`/api/tickets/${t1.id}`);
    await missedSecondsAgo(t1.id, 8 * 3600 + 1);

    const res = await barista.post(`/api/tickets/${t1.id}/restore`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("RESTORE_WINDOW_CLOSED");
    const row = await ticketRow(pool, t1.id);
    expect(row.status).toBe("NO_SHOW");
    expect(row.no_show_at).toBeTruthy();
    expect((await eventsOf(pool, t1.id)).at(-1)).toMatchObject({ from_status: "MISSED", to_status: "NO_SHOW" });

    const rejoin = await boom.post("/api/tickets").send({ categoryId: SB, partySize: 2 });
    expect(rejoin.status).toBe(201);
  });
});

describe("AC-M5 / BR-16: one restore only; a second miss is a no-show", () => {
  it("a restored ticket missed again ends NO_SHOW and cannot be restored", async () => {
    const { barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    await barista.post(`/api/tickets/${t1.id}/restore`).send({});
    expect((await callNext(barista)).body.ticket.id).toBe(t1.id);
    await calledSecondsAgo(t1.id, 61);

    const after = (await barista.get(`/api/tickets/${t1.id}`)).body.ticket;
    expect(after.status).toBe("NO_SHOW");
    expect((await eventsOf(pool, t1.id)).at(-1)).toMatchObject({ from_status: "CALLED", to_status: "NO_SHOW" });
    const res = await barista.post(`/api/tickets/${t1.id}/restore`).send({});
    expect(res.status).toBe(409);
  });
});

describe("AC-M6 / BR-01, BR-04: MISSED stays active; staff may still cancel or no-show it", () => {
  it("refuses a second join while MISSED", async () => {
    const { boom, barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    const res = await boom.post("/api/tickets").send({ categoryId: SB, partySize: 2 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("DUPLICATE_ACTIVE_TICKET");
  });

  it("lets staff cancel a MISSED ticket with a reason, but not the customer", async () => {
    const { boom, barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 61);
    expect((await boom.post(`/api/tickets/${t1.id}/cancel`).send({ cancelReason: "Changed my mind" })).status).toBe(409);
    const res = await barista.post(`/api/tickets/${t1.id}/cancel`).send({ cancelReason: "Guest left" });
    expect(res.status).toBe(200);
    expect(res.body.ticket.status).toBe("CANCELLED");
  });

  it("does not auto-miss a CALLED ticket that staff started serving in time", async () => {
    const { barista, t1 } = await slowBarQueue();
    await callNext(barista);
    await calledSecondsAgo(t1.id, 30);
    expect((await barista.post(`/api/tickets/${t1.id}/serve`).send({})).status).toBe(200);
    await calledSecondsAgo(t1.id, 120);
    expect((await barista.get(`/api/tickets/${t1.id}`)).body.ticket.status).toBe("SERVING");
  });
});
