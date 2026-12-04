import { z } from "zod";
import { validationError } from "./errors.js";

/** Largest PostgreSQL INTEGER: a larger id is a 400, never a database error. */
export const PG_INT_MAX = 2147483647;

/** A positive INTEGER id from a path segment, or null. */
export const parseId = (raw: string) => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 && id <= PG_INT_MAX ? id : null;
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
    z.coerce.number().int().positive().max(PG_INT_MAX, `${name} is not a valid id.`).optional(),
  );

export const requiredText = (name: string, min: number, max: number) =>
  z
    .string({ error: `${name} is required.` })
    .trim()
    .min(min, `${name} must be ${min}-${max} characters.`)
    .max(max, `${name} must be ${min}-${max} characters.`);

/** Optional text where blank becomes null. */
export const optionalText = (name: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `${name} must be at most ${max} characters.`)
    .nullish()
    .transform((v) => (v ? v : null));

/** Optional text that must be a string when sent. */
export const optionalNote = (name: string, max: number) =>
  z.string({ error: `${name} must be text.` }).trim().max(max, `${name} must be at most ${max} characters.`).optional();

export const wholeNumber = (name: string, min: number, max: number) =>
  z
    .number({ error: `${name} must be a whole number from ${min} to ${max}.` })
    .int(`${name} must be a whole number from ${min} to ${max}.`)
    .min(min, `${name} must be from ${min} to ${max}.`)
    .max(max, `${name} must be from ${min} to ${max}.`);
