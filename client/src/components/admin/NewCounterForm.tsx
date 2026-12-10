import { useState, type FormEvent } from "react";
import { api } from "../../api";
import { useApiError } from "../../useApiError";
import { ErrorBanner } from "../States";
import { FieldError, fieldsOf, inputClass } from "./fields";

/** F-04 / BR-11: create a counter; code and prefix are upper-cased before sending. */
export function NewCounterForm({ onCreated }: { onCreated: () => void }) {
  const empty = { code: "", prefix: "", name: "", estMinsPerTicket: "10", description: "" };
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = useApiError(setBanner);
  const set = (key: keyof typeof empty) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setBanner(null);
    setBusy(true);
    try {
      await api("/categories", {
        method: "POST",
        body: { ...form, code: form.code.trim().toUpperCase(), prefix: form.prefix.trim().toUpperCase(), estMinsPerTicket: Number(form.estMinsPerTicket) },
      });
      setForm(empty);
      onCreated();
    } catch (err) {
      const f = fieldsOf(err);
      if (Object.keys(f).length) setErrors(f);
      else fail(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label="New counter" className="grid gap-2 rounded-xl bg-white/70 p-4 text-sm shadow-sm sm:grid-cols-2">
      <h3 className="font-semibold text-walnut sm:col-span-2">New counter</h3>
      {banner && (
        <div className="sm:col-span-2">
          <ErrorBanner message={banner} />
        </div>
      )}
      <label>
        <span className="text-xs text-walnut/70">Code (e.g. TEA_BAR)</span>
        <input className={inputClass} value={form.code} onChange={set("code")} />
        <FieldError message={errors.code} />
      </label>
      <label>
        <span className="text-xs text-walnut/70">Prefix (2-5 letters)</span>
        <input className={inputClass} value={form.prefix} onChange={set("prefix")} />
        <FieldError message={errors.prefix} />
      </label>
      <label>
        <span className="text-xs text-walnut/70">Counter name</span>
        <input className={inputClass} value={form.name} onChange={set("name")} />
        <FieldError message={errors.name} />
      </label>
      <label>
        <span className="text-xs text-walnut/70">Minutes per guest (1-240)</span>
        <input className={inputClass} inputMode="numeric" value={form.estMinsPerTicket} onChange={set("estMinsPerTicket")} />
        <FieldError message={errors.estMinsPerTicket} />
      </label>
      <label className="sm:col-span-2">
        <span className="text-xs text-walnut/70">Description (optional)</span>
        <textarea className={inputClass} rows={2} value={form.description} onChange={set("description")} />
        <FieldError message={errors.description} />
      </label>
      <button type="submit" disabled={busy} className="justify-self-start rounded-md bg-terracotta px-4 py-2 font-semibold text-white hover:bg-terracotta-dark disabled:opacity-60">
        {busy ? "Creating…" : "Create counter"}
      </button>
    </form>
  );
}
