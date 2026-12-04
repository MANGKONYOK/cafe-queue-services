import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { AppShell } from "../components/AppShell";
import { CounterTable, HourlyChart, StationCards } from "../components/analytics/Breakdown";
import { Empty, ErrorBanner, Loading } from "../components/States";
import type { AnalyticsSummary } from "../types";
import { useApiError } from "../useApiError";

/** F-08 (FR-10, BR-09): station & per-counter operational analytics for STAFF and ADMIN. */
export function AnalyticsPage() {
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fail = useApiError(setError);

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
        fail(e);
      } finally {
        setLoading(false);
      }
    },
    [fail],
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
            <StationCards station={summary.station} />

            {summary.station.totalTickets === 0 ? (
              <Empty message="No ticket activity in selected date range" />
            ) : (
              <>
                <CounterTable rows={summary.byCategory} />

                <HourlyChart hours={summary.hourlyThroughput} />
              </>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
