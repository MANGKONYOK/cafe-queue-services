/** Ticket lifecycle (BR-04): the single source of the legal transitions. */
export const STATUSES = ["WAITING", "CALLED", "SERVING", "COMPLETED", "NO_SHOW", "CANCELLED", "MISSED"] as const;
export type TicketStatus = (typeof STATUSES)[number];

/** BR-01: a MISSED ticket still holds the guest's place at that counter until it is restored, cancelled or expires. */
export const ACTIVE_STATUSES: TicketStatus[] = ["WAITING", "CALLED", "SERVING", "MISSED"];

/** BR-15 (#28): a CALLED guest has this long to reach the counter before the ticket becomes MISSED. */
export const CALL_GRACE_SECONDS = 60;
/** BR-16 (#28): staff may restore a MISSED ticket, once, for this long after it was missed. */
export const RESTORE_WINDOW_HOURS = 8;

const LEGAL: Record<TicketStatus, TicketStatus[]> = {
  WAITING: ["CALLED", "CANCELLED"],
  CALLED: ["SERVING", "NO_SHOW", "CANCELLED", "MISSED"],
  SERVING: ["COMPLETED"],
  MISSED: ["WAITING", "NO_SHOW", "CANCELLED"],
  COMPLETED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

export const isLegal = (from: TicketStatus, to: TicketStatus) => LEGAL[from].includes(to);

const into = (to: TicketStatus) => ({ from: STATUSES.filter((s) => isLegal(s, to)), to });

export type Action = "call" | "serve" | "complete" | "noShow" | "cancel" | "miss" | "restore";

/** Each staff action and the statuses it may start from, derived from LEGAL. */
export const TRANSITIONS: Record<Action, { from: TicketStatus[]; to: TicketStatus }> = {
  call: into("CALLED"),
  serve: into("SERVING"),
  complete: into("COMPLETED"),
  noShow: into("NO_SHOW"),
  cancel: into("CANCELLED"),
  miss: into("MISSED"),
  restore: into("WAITING"),
};

/** BR-06: once called, only staff may cancel. */
export const CUSTOMER_CANCEL_FROM: TicketStatus[] = ["WAITING"];

/** BR-07: `<PREFIX>-<NNN>`, growing past 999 without truncation. */
export const formatTicketCode = (prefix: string, seq: number) => `${prefix}-${String(seq).padStart(3, "0")}`;
