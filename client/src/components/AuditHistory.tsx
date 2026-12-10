import { useState } from "react";
import { api } from "../api";
import type { TicketEvent } from "../types";

/** FR-09 (F-06): expandable, read-only audit trail of one ticket, loaded on demand from GET /tickets/:id/events. */
export function AuditHistory({ ticketId, ticketCode }: { ticketId: number; ticketCode: string }) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<TicketEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    setError(null);
    try {
      setEvents((await api<{ events: TicketEvent[] }>(`/tickets/${ticketId}/events`)).events);
    } catch (e) {
      setEvents(null);
      setError((e as Error).message);
    }
  };

  return (
    <div className="w-full">
      <button type="button" onClick={toggle} aria-expanded={open} className="text-xs text-walnut/70 underline">
        Audit history
      </button>
      {open && error && <p role="alert" className="mt-1 text-xs text-terracotta-dark">{error}</p>}
      {open && !error && !events && <p className="mt-1 text-xs text-walnut/60">Loading history…</p>}
      {open && events && (
        <ul aria-label={`Audit history of ${ticketCode}`} className="mt-1 space-y-1 border-l-2 border-limewash pl-3 text-xs text-ink/80">
          {events.map((e) => (
            <li key={e.id}>
              <span className="font-mono">{e.fromStatus ?? "Joined"} → {e.toStatus}</span>
              {" · "}
              <span>{e.actorName} ({e.actorRole})</span>
              {e.note && <span> · “{e.note}”</span>}
              {" · "}
              <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString()}</time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
