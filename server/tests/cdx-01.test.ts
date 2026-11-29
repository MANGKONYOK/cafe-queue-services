import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { categoryId, eventsOf, loginAs, makeTestApp, passwords, resetAndSeed, ticketRow } from "./helpers.js";

/**
 * CDX-01 (issue #29, TA controlled defect exercise): call-next must only call WAITING tickets of the counter
 * in the URL (BR-10 / AC-15) and never touch another counter's queue (BR-09). The existing TEST-17 only used
 * one counter, so it could not catch a query that ignores the counter.
 */
const { app, pool } = makeTestApp();
let SB: number, EB: number, DL: number;

beforeEach(async () => {
  await resetAndSeed(pool);
  await pool.query("UPDATE service_categories SET is_open = (code <> 'ROASTERY_CONSULT')");
  [SB, EB, DL] = await Promise.all(["SLOW_BAR", "ESPRESSO_BAR", "DESSERT_LOUNGE"].map((c) => categoryId(pool, c)));
});
afterAll(() => pool.end());

const as = (email: string, kind: keyof typeof passwords) => loginAs(app, email, passwords[kind]).then((r) => r.agent);
const join = async (agent: request.Agent, category: number) =>
  (await agent.post("/api/tickets").send({ categoryId: category, partySize: 2 })).body.ticket;

/** The other counter's ticket must be exactly as the customer left it: WAITING, never called, one history row. */
async function expectUntouched(id: number) {
  const row = await ticketRow(pool, id);
  expect(row.status).toBe("WAITING");
  expect(row.called_at).toBeNull();
  expect(row.assigned_staff_id).toBeNull();
  expect(await eventsOf(pool, id)).toHaveLength(1);
}

describe("CDX-01 / AC-15, BR-10: call-next stays inside its own counter", () => {
  it("answers 409 QUEUE_EMPTY on an empty Slow Bar while EB-001 waits at the Espresso Bar", async () => {
    const eb = await join(await as("boom@omkoi.coffee", "customer"), EB);
    expect(eb).toMatchObject({ ticketCode: "EB-001", status: "WAITING" });
    const barista = await as("barista@omkoi.coffee", "staff");

    const res = await barista.post(`/api/categories/${SB}/call-next`).send({ counterName: "Slow Bar 1" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("QUEUE_EMPTY");
    await expectUntouched(eb.id);
  });

  it("calls SB-002 from the Slow Bar even when EB-001 has a lower number", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const sb1 = await join(boom, SB);
    await boom.post(`/api/tickets/${sb1.id}/cancel`).send({ cancelReason: "Wrong counter" });
    const sb2 = await join(await as("hongtae@omkoi.coffee", "customer"), SB);
    const eb = await join(boom, EB);
    expect([sb2.ticketCode, eb.ticketCode]).toEqual(["SB-002", "EB-001"]);
    const barista = await as("barista@omkoi.coffee", "staff");

    const res = await barista.post(`/api/categories/${SB}/call-next`).send({});
    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({ id: sb2.id, ticketCode: "SB-002", status: "CALLED", categoryId: SB });
    await expectUntouched(eb.id);
  });
});

describe("CDX-01 / BR-09: call-next never reaches a counter the staff member is not assigned to", () => {
  it("dessert staff on an empty Dessert Lounge get 409 and cannot call EB-001", async () => {
    const eb = await join(await as("boom@omkoi.coffee", "customer"), EB);
    const dessert = await as("dessert@omkoi.coffee", "staff");

    const res = await dessert.post(`/api/categories/${DL}/call-next`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("QUEUE_EMPTY");
    await expectUntouched(eb.id);
  });
});
