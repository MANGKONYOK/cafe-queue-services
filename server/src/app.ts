import fs from "node:fs";
import path from "node:path";
import compression from "compression";
import express, { type Response } from "express";
import type { Config } from "./config.js";
import type { Pool } from "./db/pool.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { analyticsRouter } from "./routes/analytics.js";
import { authRouter } from "./routes/auth.js";
import { categoriesRouter } from "./routes/categories.js";
import { healthRouter } from "./routes/health.js";
import { menuRouter } from "./routes/menu.js";
import { staffRouter } from "./routes/staff.js";
import { ticketsRouter } from "./routes/tickets.js";
import { securityHeaders } from "./security.js";
import { sessionMiddleware } from "./session.js";

const IMMUTABLE = "public, max-age=31536000, immutable";

export interface AppOptions {
  config: Config;
  pool: Pool;
  /** Built client (client/dist); served from the same origin when present. */
  clientDist?: string;
}

export function createApp({ config, pool, clientDist }: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  if (config.isProduction) app.set("trust proxy", 1); // Secure cookies behind Cloud Run's proxy
  app.use(securityHeaders(config.isProduction));
  app.use(compression());
  app.use(express.json({ limit: "10kb" }));

  app.use("/api", healthRouter(pool, config.appVersion));
  app.use("/api", sessionMiddleware(config, pool));
  app.use("/api/auth", authRouter(config, pool));
  app.use("/api/categories", categoriesRouter(pool));
  app.use("/api/tickets", ticketsRouter(pool));
  app.use("/api/staff", staffRouter(pool));
  app.use("/api/menu", menuRouter(pool));
  app.use("/api/analytics", analyticsRouter(pool));
  app.use("/api", notFoundHandler);

  if (clientDist && fs.existsSync(path.join(clientDist, "index.html"))) {
    const assets = path.join(clientDist, "assets") + path.sep;
    // I-17: hashed bundle files never change; index.html is checked on every visit so a release shows at once.
    const cacheFor = (res: Response, file: string) => {
      if (file.startsWith(assets)) res.setHeader("Cache-Control", IMMUTABLE);
      else if (path.basename(file) === "index.html") res.setHeader("Cache-Control", "no-cache");
    };
    app.use(express.static(clientDist, { setHeaders: cacheFor }));
    app.get("*", (_req, res) => res.sendFile(path.join(clientDist, "index.html"), { headers: { "Cache-Control": "no-cache" } }));
  }

  app.use(errorHandler);
  return app;
}
