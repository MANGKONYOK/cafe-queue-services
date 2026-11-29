import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { categoryId, loginAs, makeTestApp, passwords, resetAndSeed } from "./helpers.js";

/**
 * F-05 (Sprint 2): menu directory and ticket itemization (FR-09, BR-13).
 * Contract: docs/sprints/sprint-2/f05-ticket-itemization.md, TEST-26 to TEST-28.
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
const menuId = async (code: string) => (await pool.query("SELECT id FROM menu_items WHERE code = $1", [code])).rows[0].id as number;
const itemRows = async (ticketId: number) =>
  (await pool.query("SELECT * FROM ticket_items WHERE ticket_id = $1 ORDER BY id", [ticketId])).rows;

describe("TEST-26 / AC-21, FR-09: menu, attach, read and remove items", () => {
  it("lists the counter's menu, stores a line, totals it, shows itemCount and removes it", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const t = await join(boom, SB);

    const menu = await boom.get(`/api/menu?categoryId=${SB}`);
    expect(menu.status).toBe(200);
    expect(menu.body.items.map((i: any) => i.code).sort()).toEqual(["SB_DOI_MON_CHONG", "SB_MAE_TUEN_GESHA"]);
    const mist = menu.body.items.find((i: any) => i.code === "SB_DOI_MON_CHONG");
    expect(mist).toMatchObject({ categoryId: SB, name: "Doi Mon Chong Mist", priceThb: 220, isAvailable: true });
    expect((await boom.get("/api/menu")).body.items).toHaveLength(7);
    expect((await boom.get("/api/menu?categoryId=")).body.items).toHaveLength(7);
    expect((await boom.get("/api/menu?categoryId=99999999999")).status).toBe(400);

    const add = await boom.post(`/api/tickets/${t.id}/items`).send({ menuItemId: mist.id, quantity: 2, brewNote: "  Less ice " });
    expect(add.status).toBe(201);
    expect(add.body.item).toMatchObject({
      ticketId: t.id, menuItemId: mist.id, menuCode: "SB_DOI_MON_CHONG", menuName: "Doi Mon Chong Mist",
      priceThb: 220, quantity: 2, brewNote: "Less ice", addedByName: "Boom",
    });
    const rows = await itemRows(t.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 2, brew_note: "Less ice" });

    const list = await boom.get(`/api/tickets/${t.id}/items`);
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ totalItems: 2, totalPriceThb: 440 });
    expect(list.body.items).toHaveLength(1);
    expect((await boom.get("/api/tickets/my")).body.tickets[0].itemCount).toBe(2);

    const del = await boom.delete(`/api/tickets/${t.id}/items/${add.body.item.id}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ deletedItemId: add.body.item.id });
    expect((await boom.get(`/api/tickets/${t.id}/items`)).body).toEqual({ items: [], totalItems: 0, totalPriceThb: 0 });
    expect((await boom.get("/api/tickets/my")).body.tickets[0].itemCount).toBe(0);
    expect((await boom.delete(`/api/tickets/${t.id}/items/${add.body.item.id}`)).status).toBe(404);
  });
});

describe("TEST-27 / AC-22, BR-13: quantity, note and counter boundaries", () => {
  it("refuses 0, 21, -1, 1.5, '2', a 161-character note, another counter's item, an unavailable and an unknown item", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const t = await join(boom, SB);
    const mist = await menuId("SB_DOI_MON_CHONG");
    const dirty = await menuId("EB_OMKOI_DIRTY");
    const post = (body: unknown) => boom.post(`/api/tickets/${t.id}/items`).send(body as object);

    for (const quantity of [0, 21, -1, 1.5, "2"]) {
      const res = await post({ menuItemId: mist, quantity });
      expect(res.status, `quantity ${quantity}`).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect((await post({ menuItemId: mist, quantity: 1, brewNote: "x".repeat(161) })).status).toBe(400);
    expect((await post({ quantity: 1 })).status).toBe(400);

    const mismatch = await post({ menuItemId: dirty, quantity: 1 });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error.code).toBe("VALIDATION_ERROR");
    expect(mismatch.body.error.details.reason).toBe("CATEGORY_MISMATCH");

    await pool.query("UPDATE menu_items SET is_available = false WHERE code = 'SB_MAE_TUEN_GESHA'");
    const unavailable = await post({ menuItemId: await menuId("SB_MAE_TUEN_GESHA"), quantity: 1 });
    expect(unavailable.status).toBe(400);
    expect(unavailable.body.error.details.reason).toBe("ITEM_UNAVAILABLE");
    expect((await boom.get(`/api/menu?categoryId=${SB}`)).body.items.map((i: any) => i.code)).toEqual(["SB_DOI_MON_CHONG"]);

    expect((await post({ menuItemId: 999999, quantity: 1 })).status).toBe(404);
    expect(await itemRows(t.id)).toHaveLength(0);

    expect((await post({ menuItemId: mist, quantity: 1 })).status).toBe(201);
    const top = await post({ menuItemId: mist, quantity: 20, brewNote: "x".repeat(160) });
    expect(top.status).toBe(201);
    const blank = await post({ menuItemId: mist, quantity: 1, brewNote: "   " });
    expect(blank.body.item.brewNote).toBeNull();
    expect((await boom.get(`/api/tickets/${t.id}/items`)).body).toMatchObject({ totalItems: 22, totalPriceThb: 22 * 220 });
  });
});

describe("TEST-27 / AC-23, BR-04, BR-13: the ticket status locks the items", () => {
  it("locks SERVING for the customer but not for staff, and locks terminal tickets for everyone", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    const t = await join(boom, SB);
    const mist = await menuId("SB_DOI_MON_CHONG");
    const first = await boom.post(`/api/tickets/${t.id}/items`).send({ menuItemId: mist, quantity: 1 });
    expect(first.status).toBe(201);

    await barista.post(`/api/categories/${SB}/call-next`).send({});
    expect((await boom.post(`/api/tickets/${t.id}/items`).send({ menuItemId: mist, quantity: 1 })).status).toBe(201); // CALLED
    await barista.post(`/api/tickets/${t.id}/serve`).send({});

    const locked = await boom.post(`/api/tickets/${t.id}/items`).send({ menuItemId: mist, quantity: 1 });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe("INVALID_STATE_TRANSITION");
    expect((await boom.delete(`/api/tickets/${t.id}/items/${first.body.item.id}`)).status).toBe(409);
    expect(await itemRows(t.id)).toHaveLength(2);

    const byStaff = await barista.post(`/api/tickets/${t.id}/items`).send({ menuItemId: mist, quantity: 3 });
    expect(byStaff.status).toBe(201);
    expect(byStaff.body.item.addedByName).toBe("Khun Noble");
    expect((await barista.delete(`/api/tickets/${t.id}/items/${byStaff.body.item.id}`)).status).toBe(200);

    await barista.post(`/api/tickets/${t.id}/complete`).send({ completionSummary: "Served Doi Mon Chong Mist" });
    expect((await barista.post(`/api/tickets/${t.id}/items`).send({ menuItemId: mist, quantity: 1 })).status).toBe(409);
    expect((await barista.delete(`/api/tickets/${t.id}/items/${first.body.item.id}`)).status).toBe(409);
    // Reading stays allowed on a finished ticket.
    const list = await boom.get(`/api/tickets/${t.id}/items`);
    expect(list.status).toBe(200);
    expect(list.body.totalItems).toBe(2);
  });

  it("locks a CANCELLED ticket", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const t = await join(boom, SB);
    await boom.post(`/api/tickets/${t.id}/cancel`).send({ cancelReason: "Changed plans" });
    expect((await boom.post(`/api/tickets/${t.id}/items`).send({ menuItemId: await menuId("SB_DOI_MON_CHONG"), quantity: 1 })).status).toBe(409);
  });
});

describe("TEST-28 / AC-24, BR-06, BR-09: items stay inside ownership and counter scope", () => {
  it("refuses another customer and an unassigned barista on GET, POST and DELETE; nothing changes", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const hongtae = await as("hongtae@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff"); // SB and EB only
    const t = await join(hongtae, DL);
    const pinecone = await menuId("DL_OMKOI_PINECONE");
    const own = await hongtae.post(`/api/tickets/${t.id}/items`).send({ menuItemId: pinecone, quantity: 1 });
    expect(own.status).toBe(201);

    for (const agent of [boom, barista]) {
      expect((await agent.get(`/api/tickets/${t.id}/items`)).status).toBe(403);
      expect((await agent.post(`/api/tickets/${t.id}/items`).send({ menuItemId: pinecone, quantity: 1 })).status).toBe(403);
      expect((await agent.delete(`/api/tickets/${t.id}/items/${own.body.item.id}`)).status).toBe(403);
    }
    expect((await boom.get("/api/tickets/999999/items")).status).toBe(403);
    expect(await itemRows(t.id)).toHaveLength(1);

    expect((await request(app).get("/api/menu")).status).toBe(401);
    expect((await request(app).get(`/api/tickets/${t.id}/items`)).status).toBe(401);

    const dessert = await as("dessert@omkoi.coffee", "staff");
    expect((await dessert.get(`/api/tickets/${t.id}/items`)).body.totalItems).toBe(1);
    const admin = await as("admin@omkoi.coffee", "admin");
    expect((await admin.post(`/api/tickets/${t.id}/items`).send({ menuItemId: pinecone, quantity: 2 })).status).toBe(201);
  });

  it("keeps the menu when the seed runs again (idempotent)", async () => {
    const { seed } = await import("../src/db/seed.js");
    await seed(pool, passwords);
    expect((await pool.query("SELECT count(*)::int AS n FROM menu_items")).rows[0].n).toBe(7);
  });
});
