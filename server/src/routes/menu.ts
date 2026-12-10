import { Router } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { asyncHandler } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import { listMenu } from "../services/items.js";
import { idQuery, parse } from "../validation.js";

const menuQuery = z.object({ categoryId: idQuery("categoryId") });

/** FR-09 (F-05): the menu directory, for every signed-in role. */
export function menuRouter(pool: Pool) {
  const router = Router();
  router.use(requireAuth(pool));
  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const { categoryId } = parse(menuQuery, req.query);
      res.json({ items: await listMenu(pool, categoryId) });
    }),
  );
  return router;
}
