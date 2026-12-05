import { useCallback, useState } from "react";
import { api } from "../api";
import { AppShell } from "../components/AppShell";
import { CategoryCard } from "../components/CategoryCard";
import { NoteDialog } from "../components/NoteDialog";
import { JoinForm } from "../components/queue/JoinForm";
import { TicketCard } from "../components/queue/TicketCard";
import { Empty, ErrorBanner, Loading } from "../components/States";
import { ACTIVE, type Category, type Ticket } from "../types";
import { usePageError } from "../useApiError";
import { usePolling } from "../usePolling";

/** Customer home (F-02): counters, join, my tickets with position, cancel while waiting. */
export function QueuePage() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [cancelling, setCancelling] = useState<Ticket | null>(null);
  const { error, failLoad, failAction, loaded, setActionError } = usePageError();

  const load = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([
        api<{ categories: Category[] }>("/categories"),
        api<{ tickets: Ticket[] }>("/tickets/my"),
      ]);
      setCategories(c.categories);
      setTickets(t.tickets);
      loaded();
    } catch (e) {
      failLoad(e);
    }
  }, [failLoad, loaded]);
  usePolling(load);

  const active = tickets?.filter((t) => ACTIVE.includes(t.status)) ?? [];
  const finished = tickets?.filter((t) => !ACTIVE.includes(t.status)) ?? [];
  const activeIn = (categoryId: number) => active.some((t) => t.categoryId === categoryId);

  return (
    <AppShell title="Customer queue">
      {error && <ErrorBanner message={error} />}
      {!categories || !tickets ? (
        !error && <Loading />
      ) : (
        <div className="space-y-8">
          <section>
            <h2 className="mb-3 text-xl font-semibold text-walnut">My tickets</h2>
            {active.length === 0 ? (
              <Empty message="No active tickets - join a counter below" />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {active.map((t) => (
                  <TicketCard key={t.id} ticket={t} onCancel={t.status === "WAITING" ? () => setCancelling(t) : undefined} onChanged={() => void load()} />
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-walnut">Choose a counter</h2>
            {categories.length === 0 ? (
              <Empty message="No counters available" />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {categories.map((c) => (
                  <CategoryCard key={c.id} category={c}>
                    {!c.isOpen ? (
                      <p className="text-sm text-walnut/60">Paused - not taking new guests right now.</p>
                    ) : activeIn(c.id) ? (
                      <p className="text-sm font-medium text-pine">You're in this queue.</p>
                    ) : (
                      <JoinForm
                        category={c}
                        onJoined={() => {
                          setActionError(null);
                          void load();
                        }}
                        onError={(e) => {
                          failAction(e);
                          void load();
                        }}
                      />
                    )}
                  </CategoryCard>
                ))}
              </div>
            )}
          </section>

          {finished.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold text-walnut">Earlier tickets</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {finished.map((t) => (
                  <TicketCard key={t.id} ticket={t} onRated={() => void load()} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {cancelling && (
        <NoteDialog
          title={`Cancel ${cancelling.ticketCode}?`}
          label="Reason"
          min={3}
          max={200}
          confirm="Cancel ticket"
          onClose={() => setCancelling(null)}
          onSubmit={async (cancelReason) => {
            try {
              await api(`/tickets/${cancelling.id}/cancel`, { method: "POST", body: { cancelReason } });
              setActionError(null);
            } catch (e) {
              failAction(e); // e.g. 409: staff called the ticket just before the guest confirmed (f02 section 6)
            } finally {
              setCancelling(null);
              void load();
            }
          }}
        />
      )}
    </AppShell>
  );
}
