import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { loginAs, makeTestApp, passwords, resetAndSeed } from "./helpers.js";

const { app, pool, config } = makeTestApp();

beforeEach(() => resetAndSeed(pool));
afterAll(() => pool.end());

const login = (email: string, password: string) => request(app).post("/api/auth/login").send({ email, password });
const sessionCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith("connect.sid="));

describe("TEST-45 / I-06, BR-17: failed sign-ins are limited per email", () => {
  it("answers 429 on the 6th attempt after 5 failures, even with the right password", async () => {
    for (let i = 0; i < 5; i++) expect((await login("admin@omkoi.coffee", "wrong-password")).status).toBe(401);
    const sixth = await login("ADMIN@omkoi.coffee ", passwords.admin);
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe("TOO_MANY_ATTEMPTS");
    expect(Number(sixth.headers["retry-after"])).toBeGreaterThan(890);
    expect(Number(sixth.headers["retry-after"])).toBeLessThanOrEqual(900);
    expect(sessionCookie(sixth)).toBeUndefined();
    expect((await login("boom@omkoi.coffee", passwords.customer)).status).toBe(200);
  });

  it("lets the right password in again after the 15-minute window", async () => {
    for (let i = 0; i < 6; i++) await login("admin@omkoi.coffee", "wrong-password");
    expect((await login("admin@omkoi.coffee", passwords.admin)).status).toBe(429);
    await pool.query("UPDATE login_attempts SET window_start = window_start - interval '16 minutes', locked_until = now() - interval '1 second'");
    expect((await login("admin@omkoi.coffee", passwords.admin)).status).toBe(200);
    expect((await pool.query("SELECT count(*)::int AS n FROM login_attempts")).rows[0].n).toBe(0);
  });

  it("starts counting again after a successful sign-in, and counts unknown emails too", async () => {
    for (let i = 0; i < 4; i++) await login("boom@omkoi.coffee", "wrong-password");
    expect((await login("boom@omkoi.coffee", passwords.customer)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login("boom@omkoi.coffee", "wrong-password")).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await login("nobody@omkoi.coffee", "wrong-password")).status).toBe(401);
    expect((await login("nobody@omkoi.coffee", "wrong-password")).status).toBe(429);
  });
});

describe("TEST-47 / I-16: security response headers", () => {
  it("sends CSP with frame-ancestors 'none', nosniff and a referrer policy on API answers and errors", async () => {
    for (const res of [await request(app).get("/api/health"), await request(app).get("/api/auth/me")]) {
      expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["referrer-policy"]).toBe("no-referrer");
      expect(res.headers["strict-transport-security"]).toBeUndefined();
    }
  });

  it("adds Strict-Transport-Security in production", async () => {
    const prod = loadConfig({ ...process.env, NODE_ENV: "production", SESSION_SECRET: "p".repeat(40) });
    const res = await request(createApp({ config: prod, pool })).get("/api/health");
    expect(res.headers["strict-transport-security"]).toMatch(/max-age=\d{7,}/);
  });
});

describe("TEST-48 / I-17, I-04: the web client bundle is compressed and cached", () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "omkoi-dist-"));
  fs.mkdirSync(path.join(dist, "assets"));
  fs.writeFileSync(path.join(dist, "index.html"), '<!doctype html><div id="root"></div><script type="module" src="/assets/index-a1b2c3.js"></script>');
  fs.writeFileSync(path.join(dist, "assets", "index-a1b2c3.js"), `export const x = "${"omkoi ".repeat(1000)}";\n`);
  const web = createApp({ config, pool, clientDist: dist });
  afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

  it("serves /assets/* gzipped with a one-year immutable cache", async () => {
    const res = await request(web).get("/assets/index-a1b2c3.js").set("Accept-Encoding", "gzip");
    expect(res.status).toBe(200);
    expect(res.headers["content-encoding"]).toBe("gzip");
    expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("serves index.html, directly or as the SPA fallback, with no-cache", async () => {
    for (const url of ["/", "/index.html", "/staff"]) {
      const res = await request(web).get(url);
      expect(res.status).toBe(200);
      expect(res.text).toContain('<div id="root">');
      expect(res.headers["cache-control"]).toBe("no-cache");
    }
  });

  it("answers a malformed page URL with 400, not 500", async () => {
    expect((await request(web).get("/%E0%A4%A")).status).toBe(400);
  });
});

describe("TEST-49 / I-18: sign-out always clears the cookie", () => {
  it("answers 200 and clears the cookie for an unknown session", async () => {
    const { agent } = await loginAs(app, "boom@omkoi.coffee", passwords.customer);
    await pool.query("DELETE FROM user_sessions");
    const res = await agent.post("/api/auth/logout");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "logged_out" });
    expect(sessionCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it("answers 200, deletes the row and clears the cookie for a session past its 8 hours", async () => {
    const { agent } = await loginAs(app, "boom@omkoi.coffee", passwords.customer);
    const nineHoursAgo = Date.now() - 9 * 60 * 60 * 1000;
    await pool.query("UPDATE user_sessions SET sess = jsonb_set(sess::jsonb, '{loginAt}', to_jsonb($1::bigint))::json", [nineHoursAgo]);
    const res = await agent.post("/api/auth/logout");
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect((await pool.query("SELECT count(*)::int AS n FROM user_sessions")).rows[0].n).toBe(0);
  });
});
