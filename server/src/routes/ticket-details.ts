import type { Request, Router } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.js";
import { asyncHandler, validationError } from "../errors.js";
import { requireRole } from "../middleware/auth.js";
import { DEFAULT_RECALL_NOTE, listEvents, recallTicket } from "../services/audit.js";
import { findFeedback, submitFeedback } from "../services/feedback.js";
import { addItem, listItems, removeItem } from "../services/items.js";
import { ticketById, type TicketRow } from "../services/tickets.js";
import { idField, optionalNote, parse, parseId, wholeNumber } from "../validation.js";

const recallBody = z.object({ note: optionalNote("note", 200) });
const itemBody = z.object({
  menuItemId: idField("menuItemId"),
  quantity: wholeNumber("quantity", 1, 20),
  brewNote: optionalNote("brewNote", 160),
});
const feedbackBody = z.object({
  rating: wholeNumber("rating", 1, 5),
  comment: optionalNote("comment", 500),
});

/** F-05, F-06, F-07: audit trail, recall, items and rating of one ticket, behind the same access check. */
export function addTicketDetailRoutes(router: Router, pool: Pool, load: (req: Request) => Promise<TicketRow>) {
  // FR-09 (F-06): the audit trail, for the owner, the counter's staff and admins.
  router.get(
    "/:id/events",
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      res.json({ events: await listEvents(pool, ticket.id) });
    }),
  );

  // BR-14 (F-06): assigned staff or an admin call a CALLED guest again; a blank note is the default note.
  router.post(
    "/:id/recall",
    requireRole("STAFF", "ADMIN"),
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      const { note } = parse(recallBody, req.body);
      const event = await recallTicket(pool, req.user!.id, ticket.id, note?.trim() || DEFAULT_RECALL_NOTE);
      res.json({ ticket: await ticketById(pool, ticket.id), event });
    }),
  );

  // FR-09 (F-05): the items of a ticket, for the owner, the counter's staff and admins.
  router.get(
    "/:id/items",
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      res.json(await listItems(pool, ticket.id));
    }),
  );

  // BR-13 (F-05): attach an item of the ticket's own counter while the status allows it.
  router.post(
    "/:id/items",
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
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
      const ticket = await load(req);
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
      const ticket = await load(req);
      res.json({ feedback: await findFeedback(pool, ticket.id) });
    }),
  );

  // BR-08 (F-07): only the owner rates, once, and only a COMPLETED ticket.
  router.post(
    "/:id/feedback",
    requireRole("CUSTOMER"),
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      const { rating, comment } = parse(feedbackBody, req.body);
      const feedback = await submitFeedback(pool, req.user!.id, ticket.id, rating, comment || null);
      res.status(201).json({ feedback });
    }),
  );
}
