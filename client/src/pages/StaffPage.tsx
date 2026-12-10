import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { AppShell } from "../components/AppShell";
import { NoteDialog } from "../components/NoteDialog";
import { Empty, ErrorBanner, Loading } from "../components/States";
import { TicketRow, type NoteAction } from "../components/staff/TicketRow";
import { ACTIVE, type Category, type Ticket, type TicketPage, type TicketStatus } from "../types";
import { usePageError } from "../useApiError";
import { usePolling } from "../usePolling";

type Filter = "ACTIVE" | TicketStatus;
const FILTERS: Filter[] = ["ACTIVE", "WAITING", "CALLED", "MISSED", "SERVING", "COMPLETED", "NO_SHOW", "CANCELLED"];
// D-9 (I-11): finished tickets are not polled with the queue; they load on demand, a page at a time.
const HISTORY: Filter[] = ["COMPLETED", "NO_SHOW", "CANCELLED"];
const PAGE = 50;
type History = { tickets: Ticket[]; next: string | null };

type Dialog = { ticket: Ticket; kind: NoteAction };
const DIALOG = {
  complete: { title: "Complete service", label: "Completion summary", min: 5, max: 500, confirm: "Complete", field: "completionSummary" },
  "no-show": { title: "Mark no-show", label: "No-show note", min: 3, max: 200, confirm: "Mark no-show", field: "noShowNote" },
  cancel: { title: "Cancel ticket", label: "Reason", min: 3, max: 200, confirm: "Cancel ticket", field: "cancelReason" },
} as const;

/** Staff and admin console (F-03): one tab per assigned counter, call next, serve, complete, no-show, cancel, restore (#28). */
export function StaffPage() {
  const { user, refresh } = useAuth();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [tab, setTab] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("ACTIVE");
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const extended = useRef(false); // true once Load more was used: polling then keeps the loaded pages
  const latest = useRef(0); // I-08: only the newest load may write the list
  const [station, setStation] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const counters = useMemo(
    () => (categories ?? []).filter((c) => user?.assignedCategoryIds?.includes(c.id)),
    [categories, user],
  );
  const current = (tab !== null && counters.some((c) => c.id === tab) ? tab : counters[0]?.id) ?? null;

  const { error, failLoad, failAction, loaded, setActionError } = usePageError();

  const load = useCallback(async () => {
    const run = ++latest.current;
    const stale = () => run !== latest.current;
    try {
      // Counters and assignments are re-read on every poll, so admin changes show without a reload.
      const [c, me] = await Promise.all([api<{ categories: Category[] }>("/categories"), refresh()]);
      if (stale()) return;
      setCategories(c.categories);
      if (!me) return;
      const assigned = me.assignedCategoryIds ?? [];
      // I-07: a tab whose counter was un-assigned falls back to the first counter still assigned.
      const id = tab !== null && assigned.includes(tab) ? tab : c.categories.find((x) => assigned.includes(x.id))?.id;
      if (tab !== null && id !== tab) {
        setTab(null);
        setTickets(null);
      }
      if (id === undefined) {
        loaded();
        return setTickets([]);
      }
      const active = await api<TicketPage>(`/tickets?categoryId=${id}&status=ACTIVE`);
      if (stale()) return;
      setTickets(active.tickets);
      if (HISTORY.includes(filter) && !extended.current) {
        const page = await api<TicketPage>(`/tickets?categoryId=${id}&status=${filter}&limit=${PAGE}`);
        if (stale()) return;
        setHistory({ tickets: page.tickets, next: page.nextCursor });
      }
      loaded();
    } catch (e) {
      if (!stale()) failLoad(e);
    }
  }, [tab, filter, refresh, failLoad, loaded]);
  usePolling(load);
  // Switching counters or the filter fetches at once instead of waiting for the next poll.
  useEffect(() => {
    extended.current = false;
    setHistory(null);
    if (tab !== null || HISTORY.includes(filter)) void load();
  }, [tab, filter]);

  const loadMore = async () => {
    if (!history?.next) return;
    try {
      const page = await api<TicketPage>(`/tickets?categoryId=${current}&status=${filter}&limit=${PAGE}&cursor=${history.next}`);
      extended.current = true;
      setHistory({ tickets: [...history.tickets, ...page.tickets], next: page.nextCursor });
    } catch (e) {
      failLoad(e);
    }
  };

  const act = async (path: string, body: unknown = {}) => {
    setBusy(true);
    setActionError(null);
    try {
      await api(path, { method: "POST", body });
    } catch (e) {
      failAction(e);
    } finally {
      setBusy(false);
      void load();
    }
  };

  const waiting = tickets?.filter((t) => t.status === "WAITING").length ?? 0;
  const isHistory = HISTORY.includes(filter);
  const list = isHistory ? (history?.tickets ?? null) : tickets;
  const shown = (list ?? []).filter((t) => (filter === "ACTIVE" ? ACTIVE.includes(t.status) : t.status === filter));

  return (
    <AppShell title="Counter console">
      {error && <ErrorBanner message={error} />}
      {!categories ? (
        !error && <Loading />
      ) : counters.length === 0 ? (
        <Empty message="No counters are assigned to you" />
      ) : (
        <div className="space-y-4">
          <div role="tablist" aria-label="Counters" className="flex flex-wrap gap-2">
            {counters.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={c.id === current}
                onClick={() => {
                  if (c.id === current) return; // already showing this counter: keep the list
                  setTab(c.id);
                  setTickets(null);
                }}
                className={`rounded-full px-4 py-1.5 text-sm font-medium ${c.id === current ? "bg-walnut text-mist" : "bg-limewash text-walnut hover:bg-limewash/70"}`}
              >
                {c.prefix} · {c.name.split(" (")[0]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-3 rounded-xl bg-white/70 p-4 shadow-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-walnut/60">Waiting</p>
              <p className="text-3xl font-bold text-walnut" aria-label="Waiting count">
                {tickets ? waiting : "…"}
              </p>
            </div>
            <label className="text-sm">
              <span className="block text-xs text-walnut/70">Station (optional)</span>
              <input
                value={station}
                onChange={(e) => setStation(e.target.value)}
                maxLength={50}
                placeholder="e.g. Slow Bar 1"
                className="rounded-md border border-limewash bg-white px-2 py-1.5"
              />
            </label>
            <button
              type="button"
              disabled={busy || waiting === 0}
              onClick={() => act(`/categories/${current}/call-next`, { counterName: station.trim() || null })}
              className="rounded-md bg-terracotta px-5 py-2 font-semibold text-white hover:bg-terracotta-dark disabled:opacity-50"
            >
              Call next
            </button>
            <label className="ml-auto text-sm">
              <span className="block text-xs text-walnut/70">Show</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="rounded-md border border-limewash bg-white px-2 py-1.5">
                {FILTERS.map((f) => (
                  <option key={f} value={f}>
                    {f === "ACTIVE" ? "Active" : f.replace("_", " ").toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!list ? (
            <Loading />
          ) : shown.length === 0 ? (
            <Empty message={filter === "ACTIVE" ? "No guests waiting" : "No tickets with this status"} />
          ) : (
            <ul className="space-y-2">
              {shown.map((t) => (
                <TicketRow
                  key={t.id}
                  ticket={t}
                  busy={busy}
                  onAct={(action) => act(`/tickets/${t.id}/${action}`)}
                  onDialog={(kind) => setDialog({ ticket: t, kind })}
                  onChanged={() => void load()}
                />
              ))}
            </ul>
          )}
          {isHistory && history?.next && (
            <button type="button" onClick={() => void loadMore()} className="rounded-md border border-limewash bg-white px-4 py-2 text-sm font-medium text-walnut hover:bg-limewash/40">
              Load more
            </button>
          )}
        </div>
      )}

      {dialog && (
        <NoteDialog
          {...DIALOG[dialog.kind]}
          title={`${DIALOG[dialog.kind].title} - ${dialog.ticket.ticketCode}`}
          onClose={() => setDialog(null)}
          onSubmit={async (text) => {
            setDialog(null);
            await act(`/tickets/${dialog.ticket.id}/${dialog.kind}`, { [DIALOG[dialog.kind].field]: text });
          }}
        />
      )}
    </AppShell>
  );
}
