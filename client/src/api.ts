/** Error shape of the API envelope `{ error: { code, message, details } }`. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const GENERIC = "Something went wrong - try again.";

/** Same-origin JSON call with the session cookie. 5xx and network errors never show technical detail. */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", GENERIC);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    if (res.status >= 500 || !e) throw new ApiError(res.status, e?.code ?? "INTERNAL_ERROR", GENERIC);
    throw new ApiError(res.status, e.code, e.message, e.details ?? {});
  }
  return data as T;
}

export type Role = "CUSTOMER" | "STAFF" | "ADMIN";

export interface User {
  id: number;
  email: string;
  fullName: string;
  role: Role;
  /** Counters a STAFF/ADMIN user may operate (BR-09); absent for customers. */
  assignedCategoryIds?: number[];
}

export type TicketStatus = "WAITING" | "CALLED" | "SERVING" | "COMPLETED" | "NO_SHOW" | "CANCELLED" | "MISSED";
/** BR-01: MISSED still holds the guest's place until it is restored, cancelled or expires (#28). */
export const ACTIVE: TicketStatus[] = ["WAITING", "CALLED", "SERVING", "MISSED"];

export interface Ticket {
  id: number;
  ticketCode: string;
  categoryId: number;
  categoryCode: string;
  categoryName: string;
  customerId: number;
  customerName: string;
  partySize: number;
  specialRequests: string | null;
  status: TicketStatus;
  counterName: string | null;
  completionSummary: string | null;
  cancelReason: string | null;
  noShowNote: string | null;
  createdAt: string;
  aheadCount: number | null;
  /** aheadCount x the counter's minutes per guest; null once no longer WAITING. */
  estWaitMins: number | null;
  /** #28: while CALLED, when the ticket becomes MISSED (called + 60 s). */
  callDeadline?: string | null;
  missedAt?: string | null;
  /** #28: while MISSED, until when staff can restore it (missed + 8 h). */
  restoreDeadline?: string | null;
  restoreCount?: number;
  /** F-06 (BR-14): recall attempts while CALLED. */
  recallCount?: number;
  lastRecalledAt?: string | null;
  /** F-05 (BR-13): sum of the quantities of the attached items. */
  itemCount?: number;
  /** F-07 (BR-08): the owner's rating, or null. */
  feedback?: TicketFeedback | null;
}

export interface MenuItem {
  id: number;
  categoryId: number;
  code: string;
  name: string;
  description: string | null;
  priceThb: number;
  isAvailable: boolean;
}

export interface TicketItem {
  id: number;
  ticketId: number;
  menuItemId: number;
  menuCode: string;
  menuName: string;
  priceThb: number;
  quantity: number;
  brewNote: string | null;
  addedByUserId: number;
  addedByName: string;
  createdAt: string;
}

export interface TicketFeedback {
  rating: number;
  comment: string | null;
  createdAt: string;
}

/** F-06 (FR-09): one audit trail row. */
export interface TicketEvent {
  id: number;
  ticketId: number;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus;
  note: string | null;
  actorId: number;
  actorName: string;
  actorRole: string;
  createdAt: string;
}

export interface Category {
  id: number;
  code: string;
  name: string;
  prefix: string;
  description: string | null;
  estMinsPerTicket: number;
  isOpen: boolean;
  waitingCount: number;
}

export interface StaffMember {
  id: number;
  fullName: string;
  email: string;
  categoryIds: number[];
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

export interface CategoryAnalytics extends AnalyticsMetrics {
  categoryId: number;
  code: string;
  name: string;
  prefix: string;
}

export interface HourlyThroughput {
  hour: number;
  count: number;
}

export interface AnalyticsSummary {
  range: { from: string | null; to: string | null };
  station: AnalyticsMetrics;
  byCategory: CategoryAnalytics[];
  hourlyThroughput: HourlyThroughput[];
}

export const homeFor = (role: Role) => (role === "CUSTOMER" ? "/queue" : "/staff");
