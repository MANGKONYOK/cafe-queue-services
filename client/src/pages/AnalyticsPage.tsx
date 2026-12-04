import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type AnalyticsSummary } from "../api";
import { useAuth } from "../auth";
import { AppShell } from "../components/AppShell";
import { Empty, ErrorBanner, Loading } from "../components/States";

const fmtMins = (v: number | null) => (v == null ? "—" : `${v} mins`);
const fmtRating = (v: number | null) => (v == null ? "—" : `${v} ★`);

/** F-08 (FR-10, BR-09): station & per-counter operational analytics for STAFF and ADMIN. */
export function AnalyticsPage() {
  const { sessionEnded } = useAuth();
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSummary = useCallback(
    async (fromVal: string, toVal: string) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (fromVal) params.set("from", fromVal);
      if (toVal) params.set("to", toVal);
      const qs = params.toString();
      try {
        setSummary(await api<AnalyticsSummary>(`/analytics/summary${qs ? `?${qs}` : ""}`));
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) sessionEnded();
        else setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [sessionEnded],
  );

  useEffect(() => {
    void fetchSummary("", "");
  }, [fetchSummary]);

  const applyFilter = (e: FormEvent) => {
    e.preventDefault();
    if (fromInput && toInput && fromInput > toInput) {
      setError("From date must be on or before To date.");
      return;
    }
    void fetchSummary(fromInput, toInput);
  };

  const resetFilter = () => {
    setFromInput("");
    setToInput("");
    void fetchSummary("", "");
  };

  const maxHourly = Math.max(1, ...(summary?.hourlyThroughput.map((h) => h.count) ?? [1]));

  return (
    <AppShell title="Analytics">
      <div className="space-y-6">
        <form onSubmit={applyFilter} className="flex flex-wrap items-end gap-3 rounded-xl border border-limewash bg-white/80 p-4 shadow-sm">
          <label className="flex flex-col text-xs text-walnut/80">
            From
            <input
              type="date"
              value={fromInput}
              onChange={(e) => setFromInput(e.target.value)}
              className="mt-1 rounded-md border border-limewash bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-terracotta"
            />
          </label>
          <label className="flex flex-col text-xs text-walnut/80">
            To
            <input
              type="date"
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              className="mt-1 rounded-md border border-limewash bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-terracotta"
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={loading} className="rounded-md bg-walnut px-4 py-1.5 text-sm font-semibold text-mist hover:bg-walnut-dark disabled:opacity-60">
              Apply
            </button>
            <button type="button" disabled={loading} onClick={resetFilter} className="rounded-md border border-walnut/30 px-3 py-1.5 text-sm text-walnut hover:bg-limewash/50 disabled:opacity-60">
              Reset
            </button>
          </div>
        </form>

        {error && <ErrorBanner message={error} />}

        {loading && !summary ? (
          <Loading label="Loading analytics…" />
        ) : summary ? (
          <>
            <section aria-label="Station summary" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ["Total tickets", String(summary.station.totalTickets)],
                ["Completed", String(summary.station.completedCount)],
                ["No-show rate", `${summary.station.noShowRatePct}%`],
                ["Avg wait", fmtMins(summary.station.avgWaitMins)],
                ["Avg service", fmtMins(summary.station.avgServiceMins)],
                ["Avg rating", fmtRating(summary.station.avgRating)],
              ].map(([label, val]) => (
                <div key={label} className="rounded-xl border border-limewash bg-white/80 p-3 shadow-sm">
                  <p className="text-xs uppercase tracking-wide text-walnut/60">{label}</p>
                  <p className="mt-1 text-xl font-bold text-walnut">{val}</p>
                </div>
              ))}
            </section>

            {summary.station.totalTickets === 0 ? (
              <Empty message="No ticket activity in selected date range" />
            ) : (
              <>
                <section className="rounded-xl border border-limewash bg-white/80 p-4 shadow-sm">
                  <h2 className="mb-3 text-base font-semibold text-walnut">By counter</h2>
                  <div className="overflow-x-auto">
                    <table aria-label="Counter breakdown" className="w-full min-w-[540px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-limewash text-xs uppercase tracking-wide text-walnut/60">
                          <th className="py-2 pr-3">Counter</th>
                          <th className="px-2 py-2 text-right">Total</th>
                          <th className="px-2 py-2 text-right">Completed</th>
                          <th className="px-2 py-2 text-right">No-show</th>
                          <th className="px-2 py-2 text-right">Avg wait</th>
                          <th className="px-2 py-2 text-right">Avg service</th>
                          <th className="pl-2 py-2 text-right">Avg rating</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.byCategory.map((c) => (
                          <tr key={c.categoryId} className="border-b border-limewash/60 last:border-none">
                            <td className="py-2 pr-3">
                              <span className="font-mono font-semibold text-walnut">{c.prefix}</span>{" "}
                              <span className="text-ink/80">{c.name.split(" (")[0]}</span>
                            </td>
                            <td className="px-2 py-2 text-right font-mono">{c.totalTickets}</td>
                            <td className="px-2 py-2 text-right font-mono">{c.completedCount}</td>
                            <td className="px-2 py-2 text-right font-mono">{c.noShowRatePct}%</td>
                            <td className="px-2 py-2 text-right font-mono">{fmtMins(c.avgWaitMins)}</td>
                            <td className="px-2 py-2 text-right font-mono">{fmtMins(c.avgServiceMins)}</td>
                            <td className="pl-2 py-2 text-right font-mono">{fmtRating(c.avgRating)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="rounded-xl border border-limewash bg-white/80 p-4 shadow-sm">
                  <h2 className="mb-3 text-base font-semibold text-walnut">Hourly throughput (UTC)</h2>
                  <ul aria-label="Hourly throughput" className="space-y-2">
                    {summary.hourlyThroughput.map((b) => (
                      <li key={b.hour} className="flex items-center gap-3 text-sm">
                        <span className="w-14 shrink-0 font-mono text-xs text-walnut/80">{String(b.hour).padStart(2, "0")}:00</span>
                        <div className="h-4 flex-1 overflow-hidden rounded-full bg-limewash/70">
                          <div
                            className="h-full rounded-full bg-terracotta"
                            style={{ width: `${Math.max(6, Math.round((b.count / maxHourly) * 100))}%` }}
                          />
                        </div>
                        <span className="w-8 shrink-0 text-right font-mono text-xs font-semibold text-walnut">{b.count}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
