import { z } from "zod";
import { validationError } from "./errors.js";

/** Largest PostgreSQL INTEGER: a larger id is a 400, never a database error. */
export const PG_INT_MAX = 2147483647;

/** I-14: digits only, no sign, no leading zero; `0x1`, `1e0`, `01` and ` 1` are not ids. */
const CANONICAL_ID = /^[1-9][0-9]*$/;

/** I-03: control characters PostgreSQL text refuses or a screen cannot show; tab, new line and CR stay allowed. */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** A positive INTEGER id in canonical form, or null. */
const parseId = (raw: string) => {
  if (!CANONICAL_ID.test(raw)) return null;
  const id = Number(raw);
  return id <= PG_INT_MAX ? id : null;
};

/** The id in a path segment, or 400 VALIDATION_ERROR. */
export const pathId = (raw: string, name = "id") => {
  const id = parseId(raw);
  if (id === null) throw validationError({ [name]: `${name} is not a valid id.` });
  return id;
};

/** A zod failure as `details.fields` ({ field: message }). */
const zodFields = (issues: { path: PropertyKey[]; message: string }[]) =>
  Object.fromEntries(issues.map((i) => [String(i.path[0] ?? "body"), i.message]));

/** Parses a body or query, or throws 400 VALIDATION_ERROR. */
export const parse = <T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> => {
  const result = schema.safeParse(value ?? {});
  if (!result.success) throw validationError(zodFields(result.error.issues));
  return result.data;
};

export const idField = (name: string) =>
  z.number({ error: `${name} must be a positive integer.` }).int().positive().max(PG_INT_MAX, `${name} is not a valid id.`);

/** An id in the query string; an empty value (?categoryId=) means not given. */
export const idQuery = (name: string) =>
  z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string({ error: `${name} is not a valid id.` })
      .refine((v) => parseId(v) !== null, `${name} is not a valid id.`)
      .transform(Number)
      .optional(),
  );

/** Any string field: no control characters (I-03). */
export const text = (name: string, error?: string) =>
  z.string(error ? { error } : undefined).refine((v) => !CONTROL_CHARS.test(v), `${name} must not contain control characters.`);

export const requiredText = (name: string, min: number, max: number) =>
  text(name, `${name} is required.`)
    .trim()
    .min(min, `${name} must be ${min}-${max} characters.`)
    .max(max, `${name} must be ${min}-${max} characters.`);

/** Optional text where blank becomes null. */
export const optionalText = (name: string, max: number) =>
  text(name)
    .trim()
    .max(max, `${name} must be at most ${max} characters.`)
    .nullish()
    .transform((v) => (v ? v : null));

/** Optional text that must be a string when sent. */
export const optionalNote = (name: string, max: number) =>
  text(name, `${name} must be text.`).trim().max(max, `${name} must be at most ${max} characters.`).optional();

export const wholeNumber = (name: string, min: number, max: number) =>
  z
    .number({ error: `${name} must be a whole number from ${min} to ${max}.` })
    .int(`${name} must be a whole number from ${min} to ${max}.`)
    .min(min, `${name} must be from ${min} to ${max}.`)
    .max(max, `${name} must be from ${min} to ${max}.`);
