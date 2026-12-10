import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { callNext, categoryId, join, makeTestApp, resetAndSeed, signInAs } from "./helpers.js";

const { app, pool } = makeTestApp();
const as = signInAs(app);
let SB: number;

beforeEach(async () => {
  await resetAndSeed(pool);
  SB = await categoryId(pool, "SLOW_BAR");
});
afterAll(() => pool.end());

const NUL = "a\u0000b";
const expectValidation = (res: request.Response, field: string) => {
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe("VALIDATION_ERROR");
  expect(res.body.error.details.fields).toHaveProperty(field);
};

describe("TEST-41 / I-01, NFR-04: a dropped database connection does not stop the API", () => {
  it("keeps answering /api/health after the pool emits a connection error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const dropped = Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" });
    expect(() => pool.emit("error", dropped, {} as never)).not.toThrow();
    expect((await request(app).get("/api/health")).status).toBe(200);
    expect((await request(app).get("/api/ready")).status).toBe(200);
    log.mockRestore();
  });
});

describe("TEST-42 / I-03: control characters in text fields are 400, never 500", () => {
  it("rejects a NUL in the sign-in email and password without a session", async () => {
    expectValidation(await request(app).post("/api/auth/login").send({ email: "a\u0000@x.co", password: "x" }), "email");
    expectValidation(await request(app).post("/api/auth/login").send({ email: "boom@omkoi.coffee", password: NUL }), "password");
  });

  it("rejects a NUL in every ticket text field, and keeps tabs and new lines", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const barista = await as("barista@omkoi.coffee", "staff");
    expectValidation(await boom.post("/api/tickets").send({ categoryId: SB, partySize: 2, specialRequests: NUL }), "specialRequests");
    const t = await join(boom, SB);
    const menuItemId = (await pool.query("SELECT id FROM menu_items WHERE code = 'SB_DOI_MON_CHONG'")).rows[0].id;
    expectValidation(await boom.post(`/api/tickets/${t.id}/items`).send({ menuItemId, quantity: 1, brewNote: NUL }), "brewNote");
    expectValidation(await boom.post(`/api/tickets/${t.id}/cancel`).send({ cancelReason: "late \u0007 bell" }), "cancelReason");
    expectValidation(await callNext(barista, SB, "Bar\u0000 1"), "counterName");
    expect((await callNext(barista, SB, "Bar 1")).status).toBe(200);
    expectValidation(await barista.post(`/api/tickets/${t.id}/recall`).send({ note: NUL }), "note");
    expectValidation(await barista.post(`/api/tickets/${t.id}/no-show`).send({ noShowNote: "gone\u001b[2J" }), "noShowNote");
    expect((await barista.post(`/api/tickets/${t.id}/serve`)).status).toBe(200);
    expectValidation(await barista.post(`/api/tickets/${t.id}/complete`).send({ completionSummary: NUL.repeat(3) }), "completionSummary");
    expect((await barista.post(`/api/tickets/${t.id}/complete`).send({ completionSummary: "Served 2x V60\n\tno sugar" })).status).toBe(200);
    expectValidation(await boom.post(`/api/tickets/${t.id}/feedback`).send({ rating: 5, comment: NUL }), "comment");
    expect((await boom.post(`/api/tickets/${t.id}/feedback`).send({ rating: 5, comment: "Floral.\nClean." })).status).toBe(201);
  });

  it("rejects a NUL in a counter name or description", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");
    const counter = { code: "NEW_BAR", prefix: "NB", name: "New Bar", estMinsPerTicket: 5 };
    expectValidation(await admin.post("/api/categories").send({ ...counter, name: "New\u0000Bar" }), "name");
    expectValidation(await admin.post("/api/categories").send({ ...counter, description: NUL }), "description");
    expectValidation(await admin.patch(`/api/categories/${SB}`).send({ name: "Slow\u0000Bar" }), "name");
  });
});

describe("TEST-43 / I-04: errors that already carry a 4xx keep it", () => {
  it("answers a malformed path with 400", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const admin = await as("admin@omkoi.coffee", "admin");
    for (const res of [await boom.get("/api/tickets/%E0%A4%A"), await admin.patch("/api/categories/%ZZ").send({ isOpen: false })]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("BAD_REQUEST");
    }
  });

  it("answers a body over 10 KB with 413 and an unsupported charset or encoding with 415", async () => {
    const big = await request(app).post("/api/auth/login").send({ email: "boom@omkoi.coffee", password: "x".repeat(11 * 1024) });
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe("PAYLOAD_TOO_LARGE");
    const charset = await request(app).post("/api/auth/login").set("Content-Type", "application/json; charset=foo").send("{}");
    const encoding = await request(app).post("/api/auth/login").set("Content-Type", "application/json").set("Content-Encoding", "bogus").send("{}");
    for (const res of [charset, encoding]) {
      expect(res.status).toBe(415);
      expect(res.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
    }
    const broken = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{");
    expect(broken.status).toBe(400);
    expect(broken.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("TEST-44 / I-05: parallel staff-assignment saves", () => {
  it("10 parallel saves all answer 200 and store exactly the request", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");
    const staffIds = (await pool.query("SELECT id FROM users WHERE role = 'STAFF' ORDER BY id")).rows.map((r) => r.id);
    const results = await Promise.all(Array.from({ length: 10 }, () => admin.put(`/api/categories/${SB}/staff`).send({ staffIds })));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200));
    const stored = await pool.query("SELECT staff_id FROM staff_counters WHERE category_id = $1 ORDER BY staff_id", [SB]);
    expect(stored.rows.map((r) => r.staff_id)).toEqual(staffIds);
  });
});

describe("TEST-46 / I-14, D-4: ids must be canonical", () => {
  const NON_CANONICAL = ["0x1", "1e0", "1.0", "+1", "01", "%201"];

  it("answers 400 for a non-canonical ticket or counter id on a path, and keeps id 1 working", async () => {
    const boom = await as("boom@omkoi.coffee", "customer");
    const admin = await as("admin@omkoi.coffee", "admin");
    const t = await join(boom, SB);
    expect(t.id).toBe(1);
    for (const raw of NON_CANONICAL) {
      expectValidation(await boom.get(`/api/tickets/${raw}`), "id");
      expectValidation(await admin.get(`/api/tickets/${raw}/events`), "id");
      expectValidation(await admin.patch(`/api/categories/${raw}`).send({ isOpen: true }), "id");
    }
    expect((await boom.get("/api/tickets/1")).status).toBe(200);
  });

  it("answers 400 for a non-canonical ?categoryId=", async () => {
    const barista = await as("barista@omkoi.coffee", "staff");
    for (const raw of NON_CANONICAL) {
      expectValidation(await barista.get(`/api/tickets?categoryId=${raw}`), "categoryId");
      expectValidation(await barista.get(`/api/menu?categoryId=${raw}`), "categoryId");
    }
    expect((await barista.get(`/api/tickets?categoryId=${SB}`)).status).toBe(200);
  });

  it("answers 404 to an admin and 403 to staff for an unknown counter on the queue list", async () => {
    const admin = await as("admin@omkoi.coffee", "admin");
    const barista = await as("barista@omkoi.coffee", "staff");
    const unknown = await admin.get("/api/tickets?categoryId=99999");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("NOT_FOUND");
    expect((await barista.get("/api/tickets?categoryId=99999")).status).toBe(403);
  });
});
