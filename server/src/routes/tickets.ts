import { Router, type Request } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { CUSTOMER_CANCEL_FROM, STATUSES, TRANSITIONS, ACTIVE_STATUSES, type TicketStatus } from "../domain/tickets.js";
import { PG_INT_MAX, asyncHandler, forbidden, notFound, parseId, validationError, zodFields } from "../errors.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { assignedCategoryIds, canOperate } from "../services/access.js";
import { addItem, listItems, removeItem } from "../services/items.js";
import {
  DEFAULT_RECALL_NOTE, findFeedback, findTicket, joinQueue, listEvents, listTickets, recallTicket, restoreTicket, submitFeedback, sweepMissed, toTicket, transition,
} from "../services/tickets.js";

const joinBody = z.object({
  categoryId: z.number({ error: "categoryId must be a positive integer." }).int().positive().max(PG_INT_MAX, "categoryId is not a valid id."),
  partySize: z.number({ error: "partySize must be an integer from 1 to 8." }).int().min(1).max(8),
  specialRequests: z
    .string()
    .trim()
    .max(280, "specialRequests must be at most 280 characters.")
    .nullish()
    .transform((v) => (v ? v : null)),
});

const text = (field: string, min: number, max: number) =>
  z.object({
    [field]: z.string({ error: `${field} is required.` }).trim().min(min, `${field} must be ${min}-${max} characters.`).max(max, `${field} must be ${min}-${max} characters.`),
  });
const cancelBody = text("cancelReason", 3, 200);
const completeBody = text("completionSummary", 5, 500);
const noShowBody = text("noShowNote", 3, 200);
// BR-14 (F-06): the recall note is optional; blank means the default note; at most 200 characters after trimming.
// BR-08 (F-07): 1-5 whole stars; the note is optional, at most 500 characters after trimming.
const feedbackBody = z.object({
  rating: z.number({ error: "rating must be a whole number from 1 to 5." }).int("rating must be a whole number from 1 to 5.").min(1, "rating must be from 1 to 5.").max(5, "rating must be from 1 to 5."),
  comment: z.string({ error: "comment must be text." }).trim().max(500, "comment must be at most 500 characters.").optional(),
});
// BR-13 (F-05): quantity 1-20 whole; the brew note is optional, at most 160 characters after trimming.
const itemBody = z.object({
  menuItemId: z.number({ error: "menuItemId must be a positive integer." }).int().positive().max(PG_INT_MAX, "menuItemId is not a valid id."),
  quantity: z.number({ error: "quantity must be a whole number from 1 to 20." }).int("quantity must be a whole number from 1 to 20.").min(1, "quantity must be from 1 to 20.").max(20, "quantity must be from 1 to 20."),
  brewNote: z.string({ error: "brewNote must be text." }).trim().max(160, "brewNote must be at most 160 characters.").optional(),
});
const recallBody = z.object({
  note: z.string({ error: "note must be text." }).trim().max(200, "note must be at most 200 characters.").optional(),
});

const listQuery = z.object({
  // An empty value (?categoryId=&status=) means "not given".
  categoryId: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.coerce.number().int().positive().max(PG_INT_MAX, "categoryId is not a valid id.").optional(),
  ),
  status: z.preprocess((v) => (v === "" ? undefined : v), z.enum([...STATUSES, "ACTIVE"]).optional()),
});

const parse = <T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> => {
  const r = schema.safeParse(value ?? {});
  if (!r.success) throw validationError(zodFields(r.error.issues));
  return r.data;
};

const ticketId = (req: Request) => parseId(String(req.params.id));

export function ticketsRouter(pool: Pool) {
  const router = Router();
  router.use(requireAuth(pool));
  // BR-15 / BR-16 (#28): apply overdue calls and closed restore windows before any ticket is read or changed.
  router.use(
    asyncHandler(async (_req, _res, next) => {
      await sweepMissed(pool);
      next();
    }),
  );

  /** Loads the ticket and enforces BR-06 / BR-09. Customers get 403 for foreign and missing tickets alike. */
  const loadForUser = async (req: Request) => {
    const user = req.user!;
    const id = ticketId(req);
    const ticket = id ? await findTicket(pool, id) : undefined;
    if (user.role === "CUSTOMER") {
      if (!ticket || ticket.customer_id !== user.id) throw forbidden();
      return ticket;
    }
    if (!ticket) throw notFound();
    if (!(await canOperate(pool, user, ticket.category_id))) throw forbidden();
    return ticket;
  };

  const reply = async (res: import("express").Response, id: number, status = 200) =>
    res.status(status).json({ ticket: toTicket((await findTicket(pool, id))!) });

  // FR-03: only customers create tickets; the owner is the session user (BR-09).
  router.post(
    "/",
    requireRole("CUSTOMER"),
    asyncHandler(async (req, res) => {
      const body = parse(joinBody, req.body);
      const id = await joinQueue(pool, req.user!.id, body);
      await reply(res, id, 201);
    }),
  );

  // FR-04: the caller's own tickets, newest first.
  router.get(
    "/my",
    asyncHandler(async (req, res) => {
      const rows = await listTickets(pool, { customerId: req.user!.id });
      res.json({ tickets: rows.map(toTicket) });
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
        categoryIds = [q.categoryId];
      } else {
        categoryIds = (await assignedCategoryIds(pool, user)) ?? [];
      }
      const statuses: TicketStatus[] | undefined = q.status === "ACTIVE" ? ACTIVE_STATUSES : q.status ? [q.status] : undefined;
      const rows = await listTickets(pool, { categoryIds, statuses });
      res.json({ tickets: rows.map(toTicket) });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      res.json({ ticket: toTicket(ticket), events: await listEvents(pool, ticket.id) });
    }),
  );

  // FR-05 / FR-07: customers cancel their own WAITING ticket; staff WAITING or CALLED on their counters.
  router.post(
    "/:id/cancel",
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      const { cancelReason } = parse(cancelBody, req.body);
      const from = req.user!.role === "CUSTOMER" ? CUSTOMER_CANCEL_FROM : TRANSITIONS.cancel.from;
      await transition(pool, req.user!.id, ticket.id, from, "CANCELLED", cancelReason);
      await reply(res, ticket.id);
    }),
  );

  const staffAction = (path: string, action: "serve" | "complete" | "noShow", body?: z.ZodTypeAny, noteField?: string) =>
    router.post(
      path,
      requireRole("STAFF", "ADMIN"),
      asyncHandler(async (req, res) => {
        const ticket = await loadForUser(req);
        const data = body ? parse(body, req.body) : {};
        const note = noteField ? (data as Record<string, string>)[noteField] : null;
        const { from, to } = TRANSITIONS[action];
        await transition(pool, req.user!.id, ticket.id, from, to, note);
        await reply(res, ticket.id);
      }),
    );

  staffAction("/:id/serve", "serve");
  staffAction("/:id/complete", "complete", completeBody, "completionSummary");
  staffAction("/:id/no-show", "noShow", noShowBody, "noShowNote");

  // BR-16 (#28): assigned staff or an admin restore a MISSED guest who is back at the counter.
  router.post(
    "/:id/restore",
    requireRole("STAFF", "ADMIN"),
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      await restoreTicket(pool, req.user!.id, ticket.id);
      await reply(res, ticket.id);
    }),
  );

  // FR-09 (F-06): the audit trail, for the owner, the counter's staff and admins.
  router.get(
    "/:id/events",
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      res.json({ events: await listEvents(pool, ticket.id) });
    }),
  );

  // BR-14 (F-06): assigned staff or an admin call a CALLED guest again.
  router.post(
    "/:id/recall",
    requireRole("STAFF", "ADMIN"),
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      const { note } = parse(recallBody, req.body ?? {});
      const event = await recallTicket(pool, req.user!.id, ticket.id, note?.trim() || DEFAULT_RECALL_NOTE);
      res.json({ ticket: toTicket((await findTicket(pool, ticket.id))!), event });
    }),
  );

  // FR-09 (F-05): the items of a ticket, for the owner, the counter's staff and admins.
  router.get(
    "/:id/items",
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      res.json(await listItems(pool, ticket.id));
    }),
  );

  // BR-13 (F-05): attach an item of the ticket's own counter while the status allows it.
  router.post(
    "/:id/items",
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      const body = parse(itemBody, req.body);
      const item = await addItem(pool, req.user!, ticket.id, {
        menuItemId: body.menuItemId, quantity: body.quantity, brewNote: body.brewNote || null,
      });
      res.status(201).json({ item });
    }),
  );

  router.delete(
    "/:id/items/:itemId",
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      const itemId = parseId(String(req.params.itemId));
      if (!itemId) throw validationError({ itemId: "itemId is not a valid id." });
      await removeItem(pool, req.user!.role, ticket.id, itemId);
      res.json({ deletedItemId: itemId });
    }),
  );

  // FR-10 (F-07): the rating of a ticket, for the owner, the counter's staff and admins.
  router.get(
    "/:id/feedback",
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      res.json({ feedback: await findFeedback(pool, ticket.id) });
    }),
  );

  // BR-08 (F-07): only the owner rates, once, and only a COMPLETED ticket.
  router.post(
    "/:id/feedback",
    requireRole("CUSTOMER"),
    asyncHandler(async (req, res) => {
      const ticket = await loadForUser(req);
      const { rating, comment } = parse(feedbackBody, req.body);
      const feedback = await submitFeedback(pool, req.user!.id, ticket.id, rating, comment || null);
      res.status(201).json({ feedback });
    }),
  );

  return router;
}
