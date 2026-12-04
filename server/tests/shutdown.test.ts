import { once } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { shutdown } from "../src/shutdown.js";
import { makeTestApp } from "./helpers.js";

describe("TEST-41 / I-01: SIGTERM closes the HTTP server, then the pool", () => {
  it("stops listening before it ends the pool", async () => {
    const { app, pool } = makeTestApp();
    const server = app.listen(0);
    await once(server, "listening");
    let listeningWhenPoolEnds: boolean | undefined;
    const end = pool.end.bind(pool);
    vi.spyOn(pool, "end").mockImplementation((async () => {
      listeningWhenPoolEnds = server.listening;
      return end();
    }) as never);
    await shutdown(server, pool);
    expect(listeningWhenPoolEnds).toBe(false);
    expect(server.listening).toBe(false);
    expect(pool.ended).toBe(true);
  });
});
