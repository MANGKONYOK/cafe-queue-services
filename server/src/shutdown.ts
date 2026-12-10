import type { Server } from "node:http";
import type { Pool } from "./db/pool.js";

/** I-01: stop taking requests, let open ones finish, then close the pool. */
export async function shutdown(server: Server, pool: Pool) {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool.end();
}
