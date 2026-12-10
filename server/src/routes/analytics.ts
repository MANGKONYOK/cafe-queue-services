import { Router } from "express";
import type { Pool } from "../db/pool.js";
import { asyncHandler, validationError } from "../errors.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { getAnalyticsSummary } from "../services/analytics.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function parseDateBound(raw: unknown, field: "from" | "to") {
  if (raw === undefined || raw === "") return { label: null, ts: null, exclusive: false };
  if (typeof raw !== "string") throw validationError({ [field]: `${field} must be a date string.` });

  const trimmed = raw.trim();
  if (!trimmed) return { label: null, ts: null, exclusive: false };

  if (DATE_ONLY.test(trimmed)) {
    const start = new Date(`${trimmed}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== trimmed) {
      throw validationError({ [field]: `${field} must be a valid YYYY-MM-DD calendar date.` });
    }
    const ts = field === "to" ? new Date(start.getTime() + 86_400_000) : start;
    return { label: trimmed, ts, exclusive: field === "to" };
  }

  if (ISO_TS.test(trimmed)) {
    const ts = new Date(trimmed);
    if (!Number.isNaN(ts.getTime())) return { label: trimmed, ts, exclusive: false };
  }

  throw validationError({ [field]: `${field} must be a valid YYYY-MM-DD date or ISO timestamp.` });
}

/** FR-10 / BR-09 (F-08): operational analytics endpoints for STAFF and ADMIN. */
export function analyticsRouter(pool: Pool) {
  const router = Router();
  router.use(requireAuth(pool));
  router.use(requireRole("STAFF", "ADMIN"));

  router.get(
    "/summary",
    asyncHandler(async (req, res) => {
      const from = parseDateBound(req.query.from, "from");
      const to = parseDateBound(req.query.to, "to");
      if (from.ts && to.ts && (to.exclusive ? from.ts >= to.ts : from.ts > to.ts)) {
        throw validationError({ from: "from must be on or before to." });
      }
      const summary = await getAnalyticsSummary(pool, req.user!, {
        from: from.label,
        to: to.label,
        fromTs: from.ts,
        toTs: to.ts,
        toExclusive: to.exclusive,
      });
      res.json(summary);
    }),
  );

  return router;
}
