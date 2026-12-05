import { useState, type FormEvent } from "react";
import { api } from "../../api";
import type { Category, StaffMember } from "../../types";
import { useApiError } from "../../useApiError";
import { OpenBadge } from "../Pill";
import { FieldError, fieldsOf, inputClass } from "./fields";

/** F-04: one counter with pause/resume, edit and staff assignment. */
export function CounterCard({
  category,
  staff,
  onChanged,
  onError,
}: {
  category: Category;
  staff: StaffMember[];
  /** Called after every action; `ok` is false when it failed, so the page keeps the error banner. */
  onChanged: (ok: boolean) => void;
  onError: (message: string) => void;
}) {
  const assigned = staff.filter((s) => s.categoryIds.includes(category.id)).map((s) => s.id);
  const [picked, setPicked] = useState<number[] | null>(null); // null = untouched, follow the server
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: category.name, estMinsPerTicket: String(category.estMinsPerTicket), description: category.description ?? "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const fail = useApiError(onError);
  const current = picked ?? assigned;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    let ok = false;
    try {
      await fn();
      ok = true;
    } catch (e) {
      const f = fieldsOf(e);
      if (Object.keys(f).length) setErrors(f);
      else fail(e);
    } finally {
      setBusy(false);
      onChanged(ok);
    }
    return ok;
  };

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    const ok = await run(() =>
      api(`/categories/${category.id}`, {
        method: "PATCH",
        body: { name: form.name, estMinsPerTicket: Number(form.estMinsPerTicket), description: form.description },
      }),
    );
    if (ok) setEditing(false);
  }

  return (
    <article aria-label={`Counter ${category.prefix}`} className="flex flex-col gap-3 rounded-xl border border-limewash bg-white/80 p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-walnut">{category.name}</h3>
          <p className="text-xs text-walnut/70">
            <span className="font-mono">{category.code}</span> · prefix <span className="font-mono">{category.prefix}</span> · {category.waitingCount} waiting ·{" "}
            {category.estMinsPerTicket} min per guest
          </p>
        </div>
        <OpenBadge open={category.isOpen} />
      </div>
      {category.description && !editing && <p className="text-sm text-ink/75">{category.description}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => api(`/categories/${category.id}`, { method: "PATCH", body: { isOpen: !category.isOpen } }))}
          className="rounded-md bg-terracotta px-3 py-1.5 text-sm font-semibold text-white hover:bg-terracotta-dark disabled:opacity-60"
        >
          {category.isOpen ? "Pause" : "Resume"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (!editing) {
              setForm({ name: category.name, estMinsPerTicket: String(category.estMinsPerTicket), description: category.description ?? "" });
              setErrors({});
            }
            setEditing((v) => !v);
          }}
          className="rounded-md border border-walnut/30 px-3 py-1.5 text-sm"
        >
          {editing ? "Close" : "Edit"}
        </button>
      </div>

      {editing && (
        <form onSubmit={saveEdit} noValidate className="grid gap-2 text-sm sm:grid-cols-2">
          <label>
            <span className="text-xs text-walnut/70">Name</span>
            <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <FieldError message={errors.name} />
          </label>
          <label>
            <span className="text-xs text-walnut/70">Minutes per guest</span>
            <input className={inputClass} inputMode="numeric" value={form.estMinsPerTicket} onChange={(e) => setForm({ ...form, estMinsPerTicket: e.target.value })} />
            <FieldError message={errors.estMinsPerTicket} />
          </label>
          <label className="sm:col-span-2">
            <span className="text-xs text-walnut/70">Description</span>
            <textarea className={inputClass} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <FieldError message={errors.description} />
          </label>
          <button type="submit" disabled={busy} className="justify-self-start rounded-md bg-pine px-3 py-1.5 font-semibold text-white disabled:opacity-60">
            Save changes
          </button>
        </form>
      )}

      <fieldset className="text-sm">
        <legend className="text-xs text-walnut/70">Staff on this counter</legend>
        {staff.length === 0 ? (
          <p className="text-walnut/60">No staff accounts</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {staff.map((s) => (
              <label key={s.id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={current.includes(s.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...current, s.id] : current.filter((id) => id !== s.id))}
                />
                {s.fullName}
              </label>
            ))}
          </div>
        )}
        <FieldError message={errors.staffIds} />
        <button
          type="button"
          disabled={busy || picked === null}
          onClick={async () => {
            setErrors({});
            if (await run(() => api(`/categories/${category.id}/staff`, { method: "PUT", body: { staffIds: current } }))) setPicked(null);
          }}
          className="mt-2 rounded-md border border-walnut/30 px-3 py-1.5 disabled:opacity-50"
        >
          Save staff
        </button>
      </fieldset>
    </article>
  );
}
