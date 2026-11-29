import type pg from "pg";
import type { Pool } from "../db/pool.js";
import { withTx } from "../db/tx.js";
import type { TicketStatus } from "../domain/tickets.js";
import { AppError, notFound } from "../errors.js";

type Db = Pool | pg.PoolClient;

/** BR-13 (F-05): who may change a ticket's items in which status. Terminal and MISSED tickets are locked for everyone. */
export const ITEM_EDIT_STATUSES: Record<"CUSTOMER" | "STAFF" | "ADMIN", TicketStatus[]> = {
  CUSTOMER: ["WAITING", "CALLED"],
  STAFF: ["WAITING", "CALLED", "SERVING"],
  ADMIN: ["WAITING", "CALLED", "SERVING"],
};

const itemsLocked = (status: string) =>
  new AppError(409, "INVALID_STATE_TRANSITION", "Items can no longer be changed on this ticket.", { from: status });
const itemRefused = (reason: "CATEGORY_MISMATCH" | "ITEM_UNAVAILABLE", message: string) =>
  new AppError(400, "VALIDATION_ERROR", "The request is not valid.", { fields: { menuItemId: message }, reason });

const toMenuItem = (m: Record<string, any>) => ({
  id: m.id, categoryId: m.category_id, code: m.code, name: m.name, description: m.description,
  priceThb: m.price_thb, isAvailable: m.is_available,
});

/** FR-09: available menu items, of one counter or of all, in a stable order. */
export async function listMenu(db: Db, categoryId?: number) {
  const { rows } = await db.query(
    `SELECT * FROM menu_items WHERE is_available AND ($1::int IS NULL OR category_id = $1) ORDER BY category_id, id`,
    [categoryId ?? null],
  );
  return rows.map(toMenuItem);
}

const SELECT_ITEM = `
  SELECT i.id, i.ticket_id, i.menu_item_id, i.quantity, i.brew_note, i.added_by_user_id, i.created_at,
         m.code AS menu_code, m.name AS menu_name, m.price_thb, u.full_name AS added_by_name
  FROM ticket_items i
  JOIN menu_items m ON m.id = i.menu_item_id
  JOIN users u ON u.id = i.added_by_user_id`;

const toItem = (i: Record<string, any>) => ({
  id: i.id, ticketId: i.ticket_id, menuItemId: i.menu_item_id, menuCode: i.menu_code, menuName: i.menu_name,
  priceThb: i.price_thb, quantity: i.quantity, brewNote: i.brew_note, addedByUserId: i.added_by_user_id,
  addedByName: i.added_by_name, createdAt: i.created_at,
});

/** The ticket's lines with the totals the panel shows. */
export async function listItems(db: Db, ticketId: number) {
  const { rows } = await db.query(`${SELECT_ITEM} WHERE i.ticket_id = $1 ORDER BY i.id`, [ticketId]);
  const items = rows.map(toItem);
  return {
    items,
    totalItems: items.reduce((n, i) => n + i.quantity, 0),
    totalPriceThb: items.reduce((n, i) => n + i.quantity * i.priceThb, 0),
  };
}

/** Locks the ticket row and enforces the BR-13 status lock for the caller's role. */
async function lockEditable(c: pg.PoolClient, ticketId: number, role: keyof typeof ITEM_EDIT_STATUSES) {
  const cur = await c.query("SELECT status, category_id FROM queue_tickets WHERE id = $1 FOR UPDATE", [ticketId]);
  if (!cur.rowCount) throw notFound();
  if (!ITEM_EDIT_STATUSES[role].includes(cur.rows[0].status)) throw itemsLocked(cur.rows[0].status);
  return cur.rows[0] as { status: TicketStatus; category_id: number };
}

/**
 * BR-13: attach one menu item. The ticket row is locked first, so a status change (for example Start serving)
 * cannot slip in between the check and the insert. Check order: 404 unknown item, 400 other counter or
 * unavailable, 409 status lock.
 */
export async function addItem(
  pool: Pool,
  user: { id: number; role: keyof typeof ITEM_EDIT_STATUSES },
  ticketId: number,
  input: { menuItemId: number; quantity: number; brewNote: string | null },
) {
  return withTx(pool, async (c) => {
    const ticket = await c.query("SELECT status, category_id FROM queue_tickets WHERE id = $1 FOR UPDATE", [ticketId]);
    if (!ticket.rowCount) throw notFound();
    const menu = await c.query("SELECT category_id, is_available FROM menu_items WHERE id = $1", [input.menuItemId]);
    if (!menu.rowCount) throw notFound();
    if (menu.rows[0].category_id !== ticket.rows[0].category_id) {
      throw itemRefused("CATEGORY_MISMATCH", "This item belongs to another counter.");
    }
    if (!menu.rows[0].is_available) throw itemRefused("ITEM_UNAVAILABLE", "This item is not available.");
    if (!ITEM_EDIT_STATUSES[user.role].includes(ticket.rows[0].status)) throw itemsLocked(ticket.rows[0].status);
    const ins = await c.query(
      `INSERT INTO ticket_items (ticket_id, menu_item_id, added_by_user_id, quantity, brew_note)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [ticketId, input.menuItemId, user.id, input.quantity, input.brewNote],
    );
    return toItem((await c.query(`${SELECT_ITEM} WHERE i.id = $1`, [ins.rows[0].id])).rows[0]);
  });
}

/** BR-13: remove one line of this ticket, under the same status lock. A line of another ticket is 404. */
export async function removeItem(pool: Pool, role: keyof typeof ITEM_EDIT_STATUSES, ticketId: number, itemId: number) {
  await withTx(pool, async (c) => {
    await lockEditable(c, ticketId, role);
    const del = await c.query("DELETE FROM ticket_items WHERE id = $1 AND ticket_id = $2", [itemId, ticketId]);
    if (!del.rowCount) throw notFound();
  });
}
