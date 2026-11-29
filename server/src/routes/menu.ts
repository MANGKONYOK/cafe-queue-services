import { Router } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { PG_INT_MAX, asyncHandler, validationError, zodFields } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import { listMenu } from "../services/items.js";

const query = z.object({
  // An empty value (?categoryId=) means "not given", as on GET /api/tickets.
  categoryId: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.coerce.number().int().positive().max(PG_INT_MAX, "categoryId is not a valid id.").optional(),
  ),
});

/** FR-09 (F-05): the menu directory, for every signed-in role. */
export function menuRouter(pool: Pool) {
  const router = Router();
  router.use(requireAuth(pool));
  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const q = query.safeParse(req.query);
      if (!q.success) throw validationError(zodFields(q.error.issues));
      res.json({ items: await listMenu(pool, q.data.categoryId) });
    }),
  );
  return router;
}
