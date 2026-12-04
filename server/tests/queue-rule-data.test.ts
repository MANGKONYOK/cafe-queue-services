import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seed } from "../src/db/seed.js";
import { callNext, categoryId, createCustomers, join, loginAs, makeTestApp, passwords, resetAndSeed, signInAs } from "./helpers.js";

const { app, pool } = makeTestApp();
const as = signInAs(app);
let SB: number, EB: number;

beforeEach(async () => {
  await resetAndSeed(pool);
  [SB, EB] = await Promise.all(["SLOW_BAR", "ESPRESSO_BAR"].map((c) => categoryId(pool, c)));
});
afterAll(() => pool.end());

const userId = async (email: string) => (await pool.query("SELECT id FROM users WHERE email = $1", [email])).rows[0].id as number;
const staffOf = async (id: number) =>
  (await pool.query("SELECT staff_id FROM staff_counters WHERE category_id = $1 ORDER BY staff_id", [id])).rows.map((r) => r.staff_id);

/** Inserts tickets straight into one counter: one fresh customer per ticket, codes SB-001 upward. */
async function insertTickets(category: number, statuses: string[]) {
  const emails = await createCustomers(pool, statuses.length);
  await pool.query(
    `INSERT INTO queue_tickets (ticket_code, category_id, customer_id, seq_no, party_size, status)
     SELECT c.prefix || '-' || lpad(s.n::text, 3, '0'), c.id, u.id, s.n, 1, s.status
     FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS s(email, status, n)
     JOIN users u ON u.email = s.email JOIN service_categories c ON c.id = $1`,
    [category, emails, statuses],
  );
  await pool.query("UPDATE service_categories SET next_seq = $2 WHERE id = $1", [category, statuses.length + 1]);
}

describe("TEST-50 / I-02: a re-seed keeps the admin's counters, menu and assignments", () => {
  it("leaves a renamed counter, its minutes, a removed barista and an edited menu item as they are", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");
    expect((await admin.patch(`/api/categories/${SB}`).send({ name: "Slow Bar (renamed by admin)", estMinsPerTicket: 25, description: "Admin text" })).status).toBe(200);
    expect((await admin.put(`/api/categories/${SB}/staff`).send({ staffIds: [] })).status).toBe(200);
    await pool.query("UPDATE menu_items SET name = 'House Gesha', price_thb = 210, is_available = false WHERE code = 'SB_MAE_TUEN_GESHA'");

    await seed(pool, passwords);

    const sb = (await pool.query("SELECT name, description, est_mins_per_ticket FROM service_categories WHERE id = $1", [SB])).rows[0];
    expect(sb).toEqual({ name: "Slow Bar (renamed by admin)", description: "Admin text", est_mins_per_ticket: 25 });
    expect(await staffOf(SB)).toEqual([]);
    expect(await staffOf(EB)).toEqual([await userId("barista@omkoi.coffee")]);
    const gesha = (await pool.query("SELECT name, price_thb, is_available FROM menu_items WHERE code = 'SB_MAE_TUEN_GESHA'")).rows[0];
    expect(gesha).toEqual({ name: "House Gesha", price_thb: 210, is_available: false });
    expect((await callNext(await as("barista@omkoi.coffee", "staff"), SB)).status).toBe(403);
  });
});

describe("TEST-51 / I-10, BR-10: call-next never skips the oldest guest", () => {
  const oldestWaiting = async () =>
    (await pool.query("SELECT id FROM queue_tickets WHERE category_id = $1 AND status = 'WAITING' ORDER BY seq_no LIMIT 1", [SB])).rows[0]?.id;

  /** Holds a row lock on ticket `id` while call-next runs, then releases it. */
  async function callNextWhileLocked(id: number, barista: Awaited<ReturnType<typeof as>>) {
    const holder = await pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM queue_tickets WHERE id = $1 FOR UPDATE", [id]);
      const pending = callNext(barista, SB).then((r) => r);
      await sleep(80);
      await holder.query("COMMIT");
      return await pending;
    } finally {
      holder.release();
    }
  }

  it("calls the oldest guest 40 times in a row while another request holds its row", async () => {
    await insertTickets(SB, Array(41).fill("WAITING"));
    const barista = await as("barista@omkoi.coffee", "staff");
    for (let i = 0; i < 40; i++) {
      const oldest = await oldestWaiting();
      const res = await callNextWhileLocked(oldest, barista);
      expect(res.status).toBe(200);
      expect(res.body.ticket.id).toBe(oldest);
    }
  });

  it("waits for the only waiting guest instead of answering QUEUE_EMPTY", async () => {
    await insertTickets(SB, ["WAITING"]);
    const res = await callNextWhileLocked(await oldestWaiting(), await as("barista@omkoi.coffee", "staff"));
    expect(res.status).toBe(200);
    expect(res.body.ticket.ticketCode).toBe("SB-001");
  });
});

describe("TEST-52 / I-11, D-9: ticket lists are bounded", () => {
  it("pages the staff list with limit and cursor, and keeps ?status=ACTIVE to the active tickets", async () => {
    await insertTickets(SB, [...Array(55).fill("COMPLETED"), ...Array(5).fill("WAITING")]);
    const barista = await as("barista@omkoi.coffee", "staff");
    expect((await barista.get(`/api/tickets?categoryId=${SB}&status=ACTIVE`)).body.tickets).toHaveLength(5);

    const first = await barista.get(`/api/tickets?categoryId=${SB}&limit=50`);
    expect(first.status).toBe(200);
    expect(first.body.tickets).toHaveLength(50);
    expect(first.body.tickets[0].ticketCode).toBe("SB-001");
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await barista.get(`/api/tickets?categoryId=${SB}&limit=50&cursor=${first.body.nextCursor}`);
    expect(second.body.tickets.map((t: { ticketCode: string }) => t.ticketCode)).toEqual(
      Array.from({ length: 10 }, (_, i) => `SB-${String(51 + i).padStart(3, "0")}`),
    );
    expect(second.body.nextCursor).toBeNull();
    expect((await barista.get(`/api/tickets?categoryId=${SB}`)).body).toMatchObject({ nextCursor: null });

    for (const bad of ["limit=0", "limit=101", "limit=abc", "cursor=x", "cursor=1"]) {
      expect((await barista.get(`/api/tickets?categoryId=${SB}&${bad}`)).status).toBe(400);
    }
  });

  it("pages a customer's own list newest first, backed by an index", async () => {
    const { agent: boom } = await loginAs(app, "boom@omkoi.coffee", passwords.customer);
    for (const category of [SB, EB, await categoryId(pool, "DESSERT_LOUNGE")]) await join(boom, category);
    const first = await boom.get("/api/tickets/my?limit=2");
    expect(first.body.tickets.map((t: { ticketCode: string }) => t.ticketCode)).toEqual(["DL-001", "EB-001"]);
    const rest = await boom.get(`/api/tickets/my?limit=2&cursor=${first.body.nextCursor}`);
    expect(rest.body.tickets.map((t: { ticketCode: string }) => t.ticketCode)).toEqual(["SB-001"]);
    expect(rest.body.nextCursor).toBeNull();
    const idx = await pool.query("SELECT indexdef FROM pg_indexes WHERE tablename = 'queue_tickets'");
    expect(idx.rows.map((r) => r.indexdef).join("\n")).toMatch(/\(customer_id, id DESC\)/);
  });
});

describe("TEST-53 / I-12, D-5, BR-06: a customer never receives staff-only data", () => {
  it("hides the no-show note, recall note and staff ids from the guest, and keeps them for staff", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const boomId = await userId("boom@omkoi.coffee");
    const t = await join(boom, SB);
    await callNext(barista, SB);
    await barista.post(`/api/tickets/${t.id}/recall`).send({ note: "internal recall" });
    await barista.post(`/api/tickets/${t.id}/no-show`).send({ noShowNote: "internal" });

    const views = [await boom.get(`/api/tickets/${t.id}`), await boom.get(`/api/tickets/${t.id}/events`), await boom.get("/api/tickets/my")];
    for (const res of views) expect(JSON.stringify(res.body)).not.toMatch(/internal/);
    const mine = views[0].body;
    expect(mine.ticket).toMatchObject({ status: "NO_SHOW", ticketCode: "SB-001" });
    expect(mine.ticket).not.toHaveProperty("noShowNote");
    expect(mine.ticket).not.toHaveProperty("assignedStaffId");
    expect(views[2].body.tickets[0]).not.toHaveProperty("noShowNote");
    expect(mine.events.map((e: { toStatus: string }) => e.toStatus)).toEqual(["WAITING", "CALLED", "CALLED", "NO_SHOW"]);
    expect(mine.events[0].actorId).toBe(boomId);
    for (const e of mine.events.slice(1)) expect(e).not.toHaveProperty("actorId");

    const staffView = (await barista.get(`/api/tickets/${t.id}`)).body;
    expect(staffView.ticket).toMatchObject({ noShowNote: "internal", assignedStaffId: await userId("barista@omkoi.coffee") });
    expect(staffView.events.map((e: { note: string | null }) => e.note)).toContain("internal recall");
    expect(staffView.events.every((e: { actorId?: number }) => typeof e.actorId === "number")).toBe(true);
  });

  it("still shows the guest a cancel reason written by staff", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const t = await join(boom, SB);
    await (await as("barista@omkoi.coffee", "staff")).post(`/api/tickets/${t.id}/cancel`).send({ cancelReason: "Bar closing early" });
    const res = await boom.get(`/api/tickets/${t.id}`);
    expect(res.body.ticket.cancelReason).toBe("Bar closing early");
    expect(res.body.events.at(-1)).toMatchObject({ toStatus: "CANCELLED", note: "Bar closing early" });
  });
});

describe("TEST-54 / I-15, D-7: the staff member who starts serving is the assigned staff", () => {
  it("records staff Y, not the caller X", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");
    const [baristaId, dessertId] = [await userId("barista@omkoi.coffee"), await userId("dessert@omkoi.coffee")];
    await admin.put(`/api/categories/${SB}/staff`).send({ staffIds: [baristaId, dessertId] });
    const t = await join(await as("boom@omkoi.coffee", "customer"), SB);
    expect((await callNext(await as("barista@omkoi.coffee", "staff"), SB)).body.ticket.assignedStaffId).toBe(baristaId);
    const served = await (await as("dessert@omkoi.coffee", "staff")).post(`/api/tickets/${t.id}/serve`);
    expect(served.status).toBe(200);
    expect(served.body.ticket.assignedStaffId).toBe(dessertId);
  });
});

describe("TEST-55 / I-19, D-8, BR-11: counter names are unique, ignoring case", () => {
  it("refuses a rename or a new counter that repeats a name in another case", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");
    expect((await admin.patch(`/api/categories/${SB}`).send({ name: "Slow Bar" })).status).toBe(200);
    const rename = await admin.patch(`/api/categories/${EB}`).send({ name: "slow bar" });
    expect(rename.status).toBe(409);
    expect(rename.body.error.code).toBe("DUPLICATE_CATEGORY");
    const create = await admin.post("/api/categories").send({ code: "SLOW_TWO", prefix: "ST", name: "SLOW BAR", estMinsPerTicket: 5 });
    expect(create.status).toBe(409);
    expect(create.body.error.code).toBe("DUPLICATE_CATEGORY");
    expect((await admin.patch(`/api/categories/${SB}`).send({ name: "SLOW BAR" })).status).toBe(200);
  });
});
