// TEST-19 setup, run by e2e/playwright.config.ts (not a Vitest suite): migrate, empty and seed the test database.
import { createPool } from "../src/db/pool.js";
import { seed, seedPasswordsFromEnv } from "../src/db/seed.js";
import migrate from "./global-setup.js";

await migrate();
const pool = createPool(process.env.DATABASE_URL!);
await pool.query("TRUNCATE users, user_sessions, login_attempts, service_categories RESTART IDENTITY CASCADE");
await seed(pool, seedPasswordsFromEnv());
await pool.end();
console.log("e2e database reset and seeded");
