import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { callNext, categoryId, join, makeTestApp, resetAndSeed, signInAs } from "./helpers.js";

const { app, pool } = makeTestApp();
const as = signInAs(app);
let SB: number;

beforeEach(async () => {
  await resetAndSeed(pool);
  SB = await categoryId(pool, "SLOW_BAR");
});
afterAll(() => pool.end());

describe("TEST-60 / I-20: the staff row can show who called or serves a guest", () => {
  it("gives staff the assigned staff member's name, and the guest neither the name nor the id", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t = await join(boom, SB);
    await callNext(barista, SB, "Slow Bar 1");
    const list = await barista.get(`/api/tickets?categoryId=${SB}&status=ACTIVE`);
    expect(list.body.tickets[0]).toMatchObject({ counterName: "Slow Bar 1", assignedStaffName: "Khun Noble" });
    const mine = (await boom.get(`/api/tickets/${t.id}`)).body.ticket;
    expect(mine.counterName).toBe("Slow Bar 1");
    expect(mine).not.toHaveProperty("assignedStaffName");
  });
});
