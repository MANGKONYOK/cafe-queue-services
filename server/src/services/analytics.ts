import type { Pool } from "../db/pool.js";
import type { AuthUser } from "../middleware/auth.js";
import { assignedCategoryIds } from "./access.js";
import { sweepMissed } from "./tickets.js";

export interface AnalyticsRange {
  from: string | null;
  to: string | null;
  fromTs: Date | null;
  toTs: Date | null;
  toExclusive: boolean;
}

export interface AnalyticsMetrics {
  totalTickets: number;
  completedCount: number;
  noShowCount: number;
  cancelledCount: number;
  activeCount: number;
  noShowRatePct: number;
  avgWaitMins: number | null;
  avgServiceMins: number | null;
  avgRating: number | null;
  ratingCount: number;
}

const ZERO_METRICS: AnalyticsMetrics = {
  totalTickets: 0,
  completedCount: 0,
  noShowCount: 0,
  cancelledCount: 0,
  activeCount: 0,
  noShowRatePct: 0,
  avgWaitMins: null,
  avgServiceMins: null,
  avgRating: null,
  ratingCount: 0,
};

const METRICS_SELECT = `
  count(t.id)::int AS total_tickets,
  count(*) FILTER (WHERE t.status = 'COMPLETED')::int AS completed_count,
  count(*) FILTER (WHERE t.status = 'NO_SHOW')::int AS no_show_count,
  count(*) FILTER (WHERE t.status = 'CANCELLED')::int AS cancelled_count,
  count(*) FILTER (WHERE t.status IN ('WAITING', 'CALLED', 'SERVING', 'MISSED'))::int AS active_count,
  COALESCE(
    ROUND(
      count(*) FILTER (WHERE t.status = 'NO_SHOW') * 100.0
      / NULLIF(count(*) FILTER (WHERE t.status IN ('COMPLETED', 'NO_SHOW')), 0),
      1
    ),
    0.0
  )::float8 AS no_show_rate_pct,
  ROUND(AVG(EXTRACT(EPOCH FROM (t.called_at - t.created_at)) / 60.0) FILTER (WHERE t.called_at IS NOT NULL)::numeric, 1)::float8 AS avg_wait_mins,
  ROUND(
    AVG(EXTRACT(EPOCH FROM (t.completed_at - t.serving_started_at)) / 60.0)
      FILTER (WHERE t.serving_started_at IS NOT NULL AND t.completed_at IS NOT NULL)::numeric,
    1
  )::float8 AS avg_service_mins,
  ROUND(AVG(tf.rating)::numeric, 1)::float8 AS avg_rating,
  count(tf.id)::int AS rating_count`;

const DATE_PREDICATE = `
  ($2::timestamptz IS NULL OR t.created_at >= $2)
  AND ($3::timestamptz IS NULL OR (CASE WHEN $4::boolean THEN t.created_at < $3 ELSE t.created_at <= $3 END))`;

const toMetrics = (r: Record<string, any>): AnalyticsMetrics => ({
  totalTickets: r.total_tickets,
  completedCount: r.completed_count,
  noShowCount: r.no_show_count,
  cancelledCount: r.cancelled_count,
  activeCount: r.active_count,
  noShowRatePct: r.no_show_rate_pct,
  avgWaitMins: r.avg_wait_mins,
  avgServiceMins: r.avg_service_mins,
  avgRating: r.avg_rating,
  ratingCount: r.rating_count,
});

/**
 * FR-10 / BR-09 (F-08): counter-scoped operational analytics over PostgreSQL records.
 * Sweeps overdue CALLED/MISSED tickets first so activeCount reflects live queue state.
 */
export async function getAnalyticsSummary(pool: Pool, user: AuthUser, range: AnalyticsRange) {
  await sweepMissed(pool);
  const categoryIds = (await assignedCategoryIds(pool, user)) ?? [];
  const rangeOut = { from: range.from, to: range.to };

  if (categoryIds.length === 0) {
    return { range: rangeOut, station: { ...ZERO_METRICS }, byCategory: [], hourlyThroughput: [] };
  }

  const params = [categoryIds, range.fromTs, range.toTs, range.toExclusive];

  const [catRes, stationRes, hourlyRes] = await Promise.all([
    pool.query(
      `SELECT c.id AS category_id, c.code, c.name, c.prefix, ${METRICS_SELECT}
       FROM service_categories c
       LEFT JOIN queue_tickets t ON t.category_id = c.id AND ${DATE_PREDICATE}
       LEFT JOIN ticket_feedback tf ON tf.ticket_id = t.id
       WHERE c.id = ANY($1::int[])
       GROUP BY c.id
       ORDER BY c.id`,
      params,
    ),
    pool.query(
      `SELECT ${METRICS_SELECT}
       FROM queue_tickets t
       LEFT JOIN ticket_feedback tf ON tf.ticket_id = t.id
       WHERE t.category_id = ANY($1::int[]) AND ${DATE_PREDICATE}`,
      params,
    ),
    pool.query(
      `SELECT EXTRACT(HOUR FROM t.created_at AT TIME ZONE 'UTC')::int AS hour, count(*)::int AS count
       FROM queue_tickets t
       WHERE t.category_id = ANY($1::int[]) AND ${DATE_PREDICATE}
       GROUP BY hour
       ORDER BY hour ASC`,
      params,
    ),
  ]);

  return {
    range: rangeOut,
    station: stationRes.rows[0] ? toMetrics(stationRes.rows[0]) : { ...ZERO_METRICS },
    byCategory: catRes.rows.map((r) => ({
      categoryId: r.category_id,
      code: r.code,
      name: r.name,
      prefix: r.prefix,
      ...toMetrics(r),
    })),
    hourlyThroughput: hourlyRes.rows.map((r) => ({ hour: r.hour, count: r.count })),
  };
}
