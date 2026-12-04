import { useState, type FormEvent } from "react";
import { api } from "../api";
import type { TicketFeedback } from "../types";

const STARS = [1, 2, 3, 4, 5];

/** F-07: a submitted rating, read-only (customer card and staff row). */
export function RatingDisplay({ feedback }: { feedback: TicketFeedback }) {
  return (
    <p className="text-sm text-walnut">
      <span aria-label={`Rated ${feedback.rating} of 5`} className="text-terracotta">
        {"★".repeat(feedback.rating)}
        <span className="text-walnut/30">{"★".repeat(5 - feedback.rating)}</span>
      </span>
      {feedback.comment && <span className="ml-2 text-ink/80">“{feedback.comment}”</span>}
    </p>
  );
}

/** F-07 (BR-08): the owner rates a COMPLETED ticket once, 1 to 5 stars with an optional note of at most 500 characters. */
export function FeedbackForm({ ticketId, onRated }: { ticketId: number; onRated: () => void }) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const tooLong = comment.trim().length > 500;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (rating === null) return setError("Choose 1 to 5 stars.");
    if (tooLong) return setError("The tasting note must be at most 500 characters.");
    setPending(true);
    setError(null);
    try {
      const note = comment.trim();
      await api(`/tickets/${ticketId}/feedback`, { method: "POST", body: note ? { rating, comment: note } : { rating } });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
      onRated();
    }
  };

  return (
    <form onSubmit={submit} className="mt-1 flex flex-col gap-2 border-t border-limewash pt-2">
      <div role="radiogroup" aria-label="Rate your tasting" className="flex gap-1">
        {STARS.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            onClick={() => setRating(n)}
            className={`text-2xl leading-none ${rating !== null && n <= rating ? "text-terracotta" : "text-walnut/30"}`}
          >
            ★
          </button>
        ))}
      </div>
      <label className="text-xs text-walnut/80">
        Tasting note (optional)
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={2}
          className="mt-1 w-full rounded-md border border-limewash bg-white px-2 py-1 text-sm outline-none focus:border-terracotta"
        />
      </label>
      <span aria-hidden="true" className={`-mt-1 block text-right text-xs ${tooLong ? "text-terracotta-dark" : "text-walnut/60"}`}>{comment.trim().length}/500</span>
      {error && <p role="alert" className="text-xs text-terracotta-dark">{error}</p>}
      <button type="submit" disabled={pending} className="self-start rounded-md bg-pine px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
        {pending ? "Sending…" : "Submit rating"}
      </button>
    </form>
  );
}
