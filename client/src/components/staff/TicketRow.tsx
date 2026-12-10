import type { Ticket } from "../../types";
import { AuditHistory } from "../AuditHistory";
import { Countdown, timeOfDay } from "../Countdown";
import { RatingDisplay } from "../Feedback";
import { OrderItems } from "../OrderItems";
import { Pill, itemCountLabel } from "../Pill";
import { StatusBadge } from "../StatusBadge";

export type NoteAction = "complete" | "no-show" | "cancel";

interface Props {
  ticket: Ticket;
  busy: boolean;
  onAct: (action: "recall" | "serve" | "restore") => void;
  onDialog: (action: NoteAction) => void;
  onChanged: () => void;
}

/** FR-06 / FR-07: one ticket in the console with the actions its status allows. */
export function TicketRow({ ticket: t, busy, onAct, onDialog, onChanged }: Props) {
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border border-limewash bg-white/80 p-3" aria-label={`Ticket ${t.ticketCode}`}>
      <span className="font-mono text-lg font-bold text-walnut">{t.ticketCode}</span>
      <StatusBadge status={t.status} />
      <span className="text-sm">
        {t.customerName} · party of {t.partySize}
      </span>
      {t.specialRequests && <span className="w-full text-xs text-ink/70 sm:w-auto">“{t.specialRequests}”</span>}
      {(t.counterName || t.assignedStaffName) && (
        <span className="text-xs text-walnut/70">
          {[t.counterName && `at ${t.counterName}`, t.assignedStaffName && `by ${t.assignedStaffName}`].filter(Boolean).join(" · ")}
        </span>
      )}
      {t.status === "CALLED" && t.callDeadline && (
        <Countdown deadline={t.callDeadline} className="font-mono text-sm text-terracotta-dark" />
      )}
      {(t.itemCount ?? 0) > 0 && <Pill>{itemCountLabel(t.itemCount!)}</Pill>}
      {t.feedback && <RatingDisplay feedback={t.feedback} />}
      {(t.recallCount ?? 0) > 0 && (
        <Pill title={t.lastRecalledAt ? `Last recalled ${timeOfDay(t.lastRecalledAt)}` : undefined}>Recalled {t.recallCount}x</Pill>
      )}
      {t.status === "MISSED" && t.restoreDeadline && (
        <span className="text-xs text-terracotta-dark">restore until {timeOfDay(t.restoreDeadline)}</span>
      )}
      <span className="ml-auto flex flex-wrap gap-2">
        {t.status === "CALLED" && (
          <>
            <button disabled={busy} onClick={() => onAct("recall")} className="rounded-md border border-pine/40 px-3 py-1.5 text-sm text-pine disabled:opacity-50">
              Recall guest
            </button>
            <button disabled={busy} onClick={() => onAct("serve")} className="rounded-md bg-pine px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
              Start serving
            </button>
            <button disabled={busy} onClick={() => onDialog("no-show")} className="rounded-md border border-walnut/30 px-3 py-1.5 text-sm">
              No-show
            </button>
          </>
        )}
        {t.status === "SERVING" && (
          <button disabled={busy} onClick={() => onDialog("complete")} className="rounded-md bg-pine px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
            Complete
          </button>
        )}
        {t.status === "MISSED" && (
          <button disabled={busy} onClick={() => onAct("restore")} className="rounded-md bg-pine px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
            Restore
          </button>
        )}
        {(t.status === "WAITING" || t.status === "CALLED" || t.status === "MISSED") && (
          <button disabled={busy} onClick={() => onDialog("cancel")} className="rounded-md border border-walnut/30 px-3 py-1.5 text-sm">
            Cancel
          </button>
        )}
      </span>
      <OrderItems ticket={t} viewer="staff" onChanged={onChanged} />
      <AuditHistory ticketId={t.id} ticketCode={t.ticketCode} />
    </li>
  );
}
