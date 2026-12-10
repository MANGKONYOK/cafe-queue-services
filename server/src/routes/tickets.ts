import { Router, type Request } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { ACTIVE_STATUSES, CUSTOMER_CANCEL_FROM, STATUSES, TRANSITIONS, type TicketStatus } from "../domain/tickets.js";
import { asyncHandler, forbidden, notFound } from "../errors.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { assignedCategoryIds, canOperate, categoryExists, loadTicketFor } from "../services/access.js";
import { eventsFor, listEvents } from "../services/audit.js";
import { joinQueue, restoreTicket, transition } from "../services/lifecycle.js";
import { sweepMissed } from "../services/missed.js";
import { MAX_PAGE, listTickets, ticketById, ticketFor, toTicket } from "../services/tickets.js";
import { cursorQuery, idField, idQuery, limitQuery, optionalText, parse, requiredText } from "../validation.js";
import { addTicketDetailRoutes } from "./ticket-details.js";

const joinBody = z.object({
  categoryId: idField("categoryId"),
  partySize: z.number({ error: "partySize must be an integer from 1 to 8." }).int().min(1).max(8),
  specialRequests: optionalText("specialRequests", 280),
});
const cancelBody = z.object({ cancelReason: requiredText("cancelReason", 3, 200) });
const completeBody = z.object({ completionSummary: requiredText("completionSummary", 5, 500) });
const noShowBody = z.object({ noShowNote: requiredText("noShowNote", 3, 200) });

const listQuery = z.object({
  categoryId: idQuery("categoryId"),
  status: z.preprocess((v) => (v === "" ? undefined : v), z.enum([...STATUSES, "ACTIVE"]).optional()),
  limit: limitQuery(MAX_PAGE),
  cursor: cursorQuery(2),
});
const myQuery = z.object({ limit: limitQuery(MAX_PAGE), cursor: cursorQuery(1) });

export function ticketsRouter(pool: Pool) {
  const router = Router();
  router.use(requireAuth(pool));
  // BR-15 / BR-16: apply overdue calls and closed restore windows before any ticket is read or changed.
  router.use(
    asyncHandler(async (_req, _res, next) => {
      await sweepMissed(pool);
      next();
    }),
  );

  const load = (req: Request) => loadTicketFor(pool, req.user!, String(req.params.id));

  // FR-03: only customers create tickets; the owner is the session user (BR-09).
  router.post(
    "/",
    requireRole("CUSTOMER"),
    asyncHandler(async (req, res) => {
      const id = await joinQueue(pool, req.user!.id, parse(joinBody, req.body));
      res.status(201).json({ ticket: ticketFor(req.user!, await ticketById(pool, id)) });
    }),
  );

  // FR-04: the caller's own tickets, newest first, a page at a time (I-11).
  router.get(
    "/my",
    asyncHandler(async (req, res) => {
      const { limit, cursor } = parse(myQuery, req.query);
      const page = await listTickets(pool, { customerId: req.user!.id }, { limit, cursor });
      res.json({ tickets: page.tickets.map((t) => ticketFor(req.user!, t)), nextCursor: page.nextCursor });
    }),
  );

  // FR-06: queue console, scoped to the staff member's counters (Admin: all).
  router.get(
    "/",
    requireRole("STAFF", "ADMIN"),
    asyncHandler(async (req, res) => {
      const q = parse(listQuery, req.query);
      const user = req.user!;
      let categoryIds: number[];
      if (q.categoryId !== undefined) {
        if (!(await canOperate(pool, user, q.categoryId))) throw forbidden();
        if (!(await categoryExists(pool, q.categoryId))) throw notFound();
        categoryIds = [q.categoryId];
      } else {
        categoryIds = (await assignedCategoryIds(pool, user)) ?? [];
      }
      const statuses: TicketStatus[] | undefined = q.status === "ACTIVE" ? ACTIVE_STATUSES : q.status ? [q.status] : undefined;
      res.json(await listTickets(pool, { categoryIds, statuses }, { limit: q.limit, cursor: q.cursor }));
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      res.json({ ticket: ticketFor(req.user!, toTicket(ticket)), events: eventsFor(req.user!, await listEvents(pool, ticket.id)) });
    }),
  );

  // FR-05 / FR-07: customers cancel their own WAITING ticket; staff WAITING or CALLED on their counters.
  router.post(
    "/:id/cancel",
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      const { cancelReason } = parse(cancelBody, req.body);
      const from = req.user!.role === "CUSTOMER" ? CUSTOMER_CANCEL_FROM : TRANSITIONS.cancel.from;
      await transition(pool, req.user!.id, ticket.id, from, "CANCELLED", cancelReason);
      res.json({ ticket: ticketFor(req.user!, await ticketById(pool, ticket.id)) });
    }),
  );

  const staffAction = (path: string, action: "serve" | "complete" | "noShow", note?: (body: unknown) => string) =>
    router.post(
      path,
      requireRole("STAFF", "ADMIN"),
      asyncHandler(async (req, res) => {
        const ticket = await load(req);
        const text = note ? note(req.body) : null;
        const { from, to } = TRANSITIONS[action];
        await transition(pool, req.user!.id, ticket.id, from, to, text);
        res.json({ ticket: await ticketById(pool, ticket.id) });
      }),
    );

  staffAction("/:id/serve", "serve");
  staffAction("/:id/complete", "complete", (body) => parse(completeBody, body).completionSummary);
  staffAction("/:id/no-show", "noShow", (body) => parse(noShowBody, body).noShowNote);

  // BR-16: assigned staff or an admin restore a MISSED guest who is back at the counter.
  router.post(
    "/:id/restore",
    requireRole("STAFF", "ADMIN"),
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      await restoreTicket(pool, req.user!.id, ticket.id);
      res.json({ ticket: await ticketById(pool, ticket.id) });
    }),
  );

  addTicketDetailRoutes(router, pool, load);
  return router;
}
