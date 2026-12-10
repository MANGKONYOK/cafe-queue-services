import { useState, type FormEvent } from "react";
import { api } from "../../api";
import type { Category } from "../../types";

/** FR-03: party size and optional special requests (at most 280 characters), then join. */
export function JoinForm({ category, onJoined, onError }: { category: Category; onJoined: () => void; onError: (e: unknown) => void }) {
  const [partySize, setPartySize] = useState(2);
  const [requests, setRequests] = useState("");
  const [pending, setPending] = useState(false);
  const tooLong = requests.trim().length > 280;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (tooLong) return;
    setPending(true);
    try {
      await api("/tickets", { method: "POST", body: { categoryId: category.id, partySize, specialRequests: requests.trim() || null } });
      setRequests("");
      onJoined();
    } catch (err) {
      onError(err); // the page's error hook ends the session on 401, as every other call does
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-1 flex flex-col gap-2 border-t border-limewash pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`party-${category.id}`} className="font-medium">
          Party size
        </label>
        <select
          id={`party-${category.id}`}
          value={partySize}
          onChange={(e) => setPartySize(Number(e.target.value))}
          className="rounded-md border border-limewash bg-white px-2 py-1"
        >
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <label className="block">
        <span className="sr-only">Special requests for {category.name}</span>
        <textarea
          value={requests}
          onChange={(e) => setRequests(e.target.value)}
          rows={2}
          placeholder="Special requests (optional)"
          aria-invalid={tooLong}
          className="w-full rounded-md border border-limewash bg-white px-3 py-2 outline-none focus:border-terracotta"
        />
        <span className={`block text-right text-xs ${tooLong ? "text-terracotta-dark" : "text-walnut/60"}`}>
          {requests.trim().length}/280
        </span>
      </label>
      <button
        type="submit"
        disabled={pending || tooLong}
        className="self-start rounded-md bg-terracotta px-4 py-2 font-semibold text-white hover:bg-terracotta-dark disabled:opacity-60"
      >
        {pending ? "Joining…" : `Join ${category.prefix} queue`}
      </button>
    </form>
  );
}
