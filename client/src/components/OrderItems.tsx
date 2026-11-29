import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type MenuItem, type Ticket, type TicketItem, type TicketStatus } from "../api";

type Items = { items: TicketItem[]; totalItems: number; totalPriceThb: number };

/** BR-13: the customer edits while WAITING or CALLED; staff and admins also while SERVING. */
const EDITABLE: Record<"customer" | "staff", TicketStatus[]> = {
  customer: ["WAITING", "CALLED"],
  staff: ["WAITING", "CALLED", "SERVING"],
};

export const itemCountLabel = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/** F-05: expandable list of the ticket's items with totals, and an add/remove form while the status allows it. */
export function OrderItems({ ticket, viewer, onChanged }: { ticket: Ticket; viewer: "customer" | "staff"; onChanged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Items | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [menuItemId, setMenuItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [brewNote, setBrewNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const editable = EDITABLE[viewer].includes(ticket.status);

  const load = useCallback(async () => {
    try {
      setData(await api<Items>(`/tickets/${ticket.id}/items`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [ticket.id]);

  useEffect(() => {
    if (!open) return;
    void load();
    if (editable) {
      api<{ items: MenuItem[] }>(`/menu?categoryId=${ticket.categoryId}`)
        .then((m) => {
          setMenu(m.items);
          setMenuItemId((cur) => cur || String(m.items[0]?.id ?? ""));
        })
        .catch((e) => setError((e as Error).message));
    }
  }, [open, editable, load, ticket.categoryId]);

  const change = async (run: () => Promise<unknown>) => {
    setPending(true);
    setError(null);
    try {
      await run();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
      await load();
      onChanged?.();
    }
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) return setError("Quantity must be a whole number from 1 to 20.");
    if (brewNote.trim().length > 160) return setError("The brew note must be at most 160 characters.");
    if (!menuItemId) return setError("Choose a menu item.");
    const note = brewNote.trim();
    void change(async () => {
      await api(`/tickets/${ticket.id}/items`, {
        method: "POST",
        body: note ? { menuItemId: Number(menuItemId), quantity: qty, brewNote: note } : { menuItemId: Number(menuItemId), quantity: qty },
      });
      setBrewNote("");
    });
  };

  return (
    <div className="w-full">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-xs text-walnut/70 underline">
        Order items
      </button>
      {open && (
        <div className="mt-1 space-y-2 border-l-2 border-limewash pl-3 text-sm">
          {error && <p role="alert" className="text-xs text-terracotta-dark">{error}</p>}
          {!data ? (
            !error && <p className="text-xs text-walnut/60">Loading items…</p>
          ) : data.items.length === 0 ? (
            <p className="text-xs text-walnut/60">No items added yet</p>
          ) : (
            <>
              <ul aria-label={`Items of ${ticket.ticketCode}`} className="space-y-1">
                {data.items.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-2 text-xs">
                    <span className="font-medium text-walnut">{i.menuName}</span>
                    <span>{i.quantity} × {i.priceThb} = {i.quantity * i.priceThb} THB</span>
                    {i.brewNote && <span className="text-ink/70">“{i.brewNote}”</span>}
                    <span className="text-walnut/60">by {i.addedByName}</span>
                    {editable && (
                      <button type="button" disabled={pending} aria-label={`Remove ${i.menuName}`} onClick={() => change(() => api(`/tickets/${ticket.id}/items/${i.id}`, { method: "DELETE" }))} className="ml-auto rounded border border-walnut/30 px-2 py-0.5 disabled:opacity-50">
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-xs font-semibold text-walnut">Total: {itemCountLabel(data.totalItems)} · {data.totalPriceThb} THB</p>
            </>
          )}
          {editable && (
            <form onSubmit={add} className="flex flex-wrap items-end gap-2 text-xs">
              <label className="flex flex-col">
                Menu item
                <select value={menuItemId} onChange={(e) => setMenuItemId(e.target.value)} className="rounded-md border border-limewash bg-white px-2 py-1">
                  {menu.map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.priceThb} THB)</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col">
                Quantity
                <input type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="w-16 rounded-md border border-limewash bg-white px-2 py-1" />
              </label>
              <label className="flex flex-col">
                Brew note (optional)
                <input value={brewNote} onChange={(e) => setBrewNote(e.target.value)} className="rounded-md border border-limewash bg-white px-2 py-1" />
              </label>
              <button type="submit" disabled={pending} className="rounded-md bg-pine px-3 py-1.5 font-semibold text-white disabled:opacity-50">
                Add item
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
