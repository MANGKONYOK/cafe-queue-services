import { useCallback, useState } from "react";
import { api } from "../api";
import { AppShell } from "../components/AppShell";
import { CounterCard } from "../components/admin/CounterCard";
import { NewCounterForm } from "../components/admin/NewCounterForm";
import { Empty, ErrorBanner, Loading } from "../components/States";
import type { Category, StaffMember } from "../types";
import { usePageError } from "../useApiError";
import { usePolling } from "../usePolling";

/** Station manager page (F-04): counters, pause/resume, edit, staff assignment, new counter. */
export function AdminPage() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const { error, failLoad, failAction, loaded, setActionError } = usePageError();

  const load = useCallback(async () => {
    try {
      const [c, s] = await Promise.all([
        api<{ categories: Category[] }>("/categories"),
        api<{ staff: StaffMember[] }>("/staff"),
      ]);
      setCategories(c.categories);
      setStaff(s.staff);
      loaded();
    } catch (e) {
      failLoad(e);
    }
  }, [failLoad, loaded]);
  usePolling(load);

  return (
    <AppShell title="Counter admin">
      <div className="space-y-6">
        {error && <ErrorBanner message={error} />}
        <h2 className="text-xl font-semibold text-walnut">Counters</h2>
        {!categories || !staff ? (
          !error && <Loading />
        ) : categories.length === 0 ? (
          <Empty message="No counters yet" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {categories.map((c) => (
              <CounterCard
                key={c.id}
                category={c}
                staff={staff}
                onChanged={(ok) => {
                  if (ok) setActionError(null); // a failed action keeps its banner (PR #52 review)
                  void load();
                }}
                onError={(m) => failAction(new Error(m))}
              />
            ))}
          </div>
        )}
        <NewCounterForm
          onCreated={() => {
            setActionError(null);
            void load();
          }}
        />
      </div>
    </AppShell>
  );
}
