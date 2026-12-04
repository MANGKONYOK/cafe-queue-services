import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { ConfigError, loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { shutdown } from "./shutdown.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// Cloud Run sends SIGKILL 10 s after SIGTERM; exit first if open requests do not finish.
const SHUTDOWN_GRACE_MS = 9000;

try {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl, config.poolMax);
  const clientDist = path.resolve(here, "..", "..", "client", "dist");
  const app = createApp({ config, pool, clientDist });
  const server = app.listen(config.port, "0.0.0.0", () => {
    console.log(`Omkoi Station API listening on port ${config.port} (${config.nodeEnv})`);
  });
  const stop = (signal: NodeJS.Signals) => {
    console.log(`${signal} received: closing the server, then the database pool`);
    setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref();
    shutdown(server, pool).then(() => process.exit(0), () => process.exit(1));
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
