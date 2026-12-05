import type { Ticket } from "../../types";
import { AuditHistory } from "../AuditHistory";
import { Countdown, timeOfDay } from "../Countdown";
import { FeedbackForm, RatingDisplay } from "../Feedback";
import { OrderItems } from "../OrderItems";
import { Pill, itemCountLabel } from "../Pill";
import { StatusBadge } from "../StatusBadge";

// FR-04 (I-20): the times a guest's ticket reached each step.
const TIMES: [keyof Ticket, string][] = [
  ["createdAt", "Joined"],
  ["calledAt", "Called"],
  ["completedAt", "Completed"],
  ["cancelledAt", "Cancelled"],
  ["noShowAt", "No-show"],
];

function TicketTimes({ ticket }: { ticket: Ticket }) {
  const shown = TIMES.filter(([key]) => ticket[key]);
  return (
    <p className="flex flex-wrap gap-x-3 text-xs text-walnut/70">
      {shown.map(([key, label]) => (
        <span key={key}>
          {label} {timeOfDay(String(ticket[key]))}
        </span>
      ))}
    </p>
  );
}

/** FR-04: one of the guest's tickets with position, call, missed state, rating, items and history. */
export function TicketCard({ ticket, onCancel, onRated, onChanged }: { ticket: Ticket; onCancel?: () => void; onRated?: () => void; onChanged?: () => void }) {
  return (
    <article className="flex flex-col gap-1 rounded-xl border border-limewash bg-white/80 p-4 shadow-sm" aria-label={`Ticket ${ticket.ticketCode}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-2xl font-bold text-walnut">{ticket.ticketCode}</span>
        <StatusBadge status={ticket.status} />
      </div>
      <p className="text-sm text-ink/75">
        {ticket.categoryName}
        {(ticket.itemCount ?? 0) > 0 && <Pill className="ml-2">{itemCountLabel(ticket.itemCount!)}</Pill>}
      </p>
      {ticket.status === "WAITING" && (
        <p className="text-sm font-medium text-walnut">
          {ticket.aheadCount === 0 ? "0 ahead - you're next" : `${ticket.aheadCount} ahead · about ${ticket.estWaitMins} min`}
        </p>
      )}
      {ticket.status === "CALLED" && (
        <p className="text-sm font-semibold text-terracotta-dark">
          Please go to {ticket.counterName ?? "the counter"} now.{" "}
          {ticket.callDeadline && <Countdown deadline={ticket.callDeadline} className="font-mono" />}
        </p>
      )}
      {ticket.status === "CALLED" && (ticket.recallCount ?? 0) > 0 && (
        <p role="status" className="text-sm font-medium text-terracotta-dark">Recalled {ticket.recallCount}x - please proceed to the counter</p>
      )}
      {ticket.status === "MISSED" && (
        <p role="status" className="text-sm font-medium text-terracotta-dark">
          {ticket.restoreDeadline
            ? `You missed your call. Show ${ticket.ticketCode} to the barista before ${timeOfDay(ticket.restoreDeadline)} to get back in line.`
            : `You missed your call. Show ${ticket.ticketCode} to the barista to get back in line.`}
        </p>
      )}
      {ticket.status === "SERVING" && <p className="text-sm text-pine">Your order is being prepared.</p>}
      {ticket.status === "CANCELLED" && ticket.cancelReason && <p className="text-sm text-ink/75">Cancelled: {ticket.cancelReason}</p>}
      {ticket.status === "COMPLETED" && ticket.completionSummary && <p className="text-sm text-ink/75">Served: {ticket.completionSummary}</p>}
      <TicketTimes ticket={ticket} />
      {onCancel && (
        <button type="button" onClick={onCancel} className="mt-1 self-start rounded-md border border-walnut/30 px-3 py-1 text-sm hover:bg-limewash">
          Cancel ticket
        </button>
      )}
      {ticket.status === "COMPLETED" && ticket.feedback && <RatingDisplay feedback={ticket.feedback} />}
      {ticket.status === "COMPLETED" && !ticket.feedback && onRated && <FeedbackForm ticketId={ticket.id} onRated={onRated} />}
      <OrderItems ticket={ticket} viewer="customer" onChanged={onChanged} />
      <AuditHistory ticketId={ticket.id} ticketCode={ticket.ticketCode} />
    </article>
  );
}
