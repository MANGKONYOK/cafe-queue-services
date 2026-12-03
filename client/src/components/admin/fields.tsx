import { ApiError } from "../../api";

export const inputClass = "w-full rounded-md border border-limewash bg-white px-2 py-1.5 outline-none focus:border-terracotta";

/** Field errors of a 400 (`details.fields`); empty for any other failure. */
export const fieldsOf = (e: unknown) =>
  e instanceof ApiError && e.status === 400 ? ((e.details.fields as Record<string, string>) ?? {}) : {};

export function FieldError({ message }: { message?: string }) {
  return message ? <span className="mt-0.5 block text-xs text-terracotta-dark">{message}</span> : null;
}
