import pg from "pg";

export type Pool = pg.Pool;
/** A pool or a client inside a transaction: anything that runs a query. */
export type Db = Pool | pg.PoolClient;

/** Connections per process; Cloud Run lowers it with PG_POOL_MAX (deployment design D-1). */
export const DEFAULT_POOL_MAX = 10;

export function createPool(connectionString: string, max: number = DEFAULT_POOL_MAX): pg.Pool {
  // A short connect timeout lets /api/ready answer 503 quickly when the database is down (NFR-04).
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 2000, max });
  // I-01: an idle client dropped by the database must not stop the process; the pool replaces it.
  pool.on("error", (err) => console.error("Database connection lost:", err.message));
  return pool;
}
