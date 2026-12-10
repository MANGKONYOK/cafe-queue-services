import type { AnalyticsMetrics, CategoryAnalytics, HourlyThroughput } from "../../types";

const fmtMins = (v: number | null) => (v == null ? "—" : `${v} mins`);
const fmtRating = (v: number | null) => (v == null ? "—" : `${v} ★`);

/** F-08: the six station KPI cards. */
export function StationCards({ station }: { station: AnalyticsMetrics }) {
  return (
    <section aria-label="Station summary" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {[
        ["Total tickets", String(station.totalTickets)],
        ["Completed", String(station.completedCount)],
        ["No-show rate", `${station.noShowRatePct}%`],
        ["Avg wait", fmtMins(station.avgWaitMins)],
        ["Avg service", fmtMins(station.avgServiceMins)],
        ["Avg rating", fmtRating(station.avgRating)],
      ].map(([label, val]) => (
        <div key={label} className="rounded-xl border border-limewash bg-white/80 p-3 shadow-sm">
          <p className="text-xs uppercase tracking-wide text-walnut/60">{label}</p>
          <p className="mt-1 text-xl font-bold text-walnut">{val}</p>
        </div>
      ))}
    </section>
  );
}

/** F-08: one row per counter in scope. */
export function CounterTable({ rows }: { rows: CategoryAnalytics[] }) {
  return (
    <section className="rounded-xl border border-limewash bg-white/80 p-4 shadow-sm">
      <h2 className="mb-3 text-base font-semibold text-walnut">By counter</h2>
      <div className="overflow-x-auto">
        <table aria-label="Counter breakdown" className="w-full min-w-[540px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-limewash text-xs uppercase tracking-wide text-walnut/60">
              <th className="py-2 pr-3">Counter</th>
              <th className="px-2 py-2 text-right [overflow-wrap:normal]" title="Total"><span className="block max-w-[3.5rem] truncate">Total</span></th>
              <th className="px-2 py-2 text-right [overflow-wrap:normal]" title="Completed"><span className="block max-w-[3.5rem] truncate">Completed</span></th>
              <th className="px-2 py-2 text-right [overflow-wrap:normal]" title="No-show"><span className="block max-w-[3.5rem] truncate">No-show</span></th>
              <th className="px-2 py-2 text-right [overflow-wrap:normal]" title="Avg wait"><span className="block max-w-[3.5rem] truncate">Avg wait</span></th>
              <th className="px-2 py-2 text-right [overflow-wrap:normal]" title="Avg service"><span className="block max-w-[3.5rem] truncate">Avg service</span></th>
              <th className="pl-2 py-2 text-right [overflow-wrap:normal]" title="Avg rating"><span className="block max-w-[3.5rem] truncate">Avg rating</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.categoryId} className="border-b border-limewash/60 last:border-none">
                <td className="py-2 pr-3 whitespace-nowrap [overflow-wrap:normal]">
                  <span className="font-mono font-semibold text-walnut">{c.prefix}</span>{" "}
                  <span className="inline-block max-w-[10rem] truncate align-bottom text-ink/80" title={c.name.split(" (")[0]}>{c.name.split(" (")[0]}</span>
                </td>
                <td className="px-2 py-2 text-right font-mono whitespace-nowrap">{c.totalTickets}</td>
                <td className="px-2 py-2 text-right font-mono whitespace-nowrap">{c.completedCount}</td>
                <td className="px-2 py-2 text-right font-mono whitespace-nowrap">{c.noShowRatePct}%</td>
                <td className="px-2 py-2 text-right font-mono whitespace-nowrap">{fmtMins(c.avgWaitMins)}</td>
                <td className="px-2 py-2 text-right font-mono whitespace-nowrap">{fmtMins(c.avgServiceMins)}</td>
                <td className="pl-2 py-2 text-right font-mono whitespace-nowrap">{fmtRating(c.avgRating)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** F-08: tickets created per UTC hour, as bars scaled to the busiest hour. */
export function HourlyChart({ hours }: { hours: HourlyThroughput[] }) {
  const maxHourly = Math.max(1, ...hours.map((h) => h.count));
  return (
    <section className="rounded-xl border border-limewash bg-white/80 p-4 shadow-sm">
      <h2 className="mb-3 text-base font-semibold text-walnut">Hourly throughput (UTC)</h2>
      <ul aria-label="Hourly throughput" className="space-y-2">
        {hours.map((b) => (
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
  );
}
