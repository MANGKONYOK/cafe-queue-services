import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { RESTORE_WINDOW_HOURS } from "./domain/tickets.js";

/** A refusal the client may see: status, stable code, safe message, optional details. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const unauthorized = () => new AppError(401, "UNAUTHORIZED", "Authentication required.");
export const forbidden = () => new AppError(403, "FORBIDDEN", "You are not allowed to do this.");
export const notFound = () => new AppError(404, "NOT_FOUND", "Resource not found.");
export const validationError = (fields: Record<string, string>) =>
  new AppError(400, "VALIDATION_ERROR", "The request is not valid.", { fields });

export const duplicateActive = () =>
  new AppError(409, "DUPLICATE_ACTIVE_TICKET", "You already hold an active ticket in this category.");
export const categoryClosed = () => new AppError(409, "CATEGORY_CLOSED", "This counter is paused and not taking new guests.");
export const queueEmpty = () => new AppError(409, "QUEUE_EMPTY", "No guests are waiting at this counter.");
export const invalidTransition = (from: string, to: string) =>
  new AppError(409, "INVALID_STATE_TRANSITION", `A ${from} ticket cannot become ${to}.`, { from, to });
export const restoreWindowClosed = () =>
  new AppError(409, "RESTORE_WINDOW_CLOSED", `This ticket was missed more than ${RESTORE_WINDOW_HOURS} hours ago and can no longer be restored.`);
export const duplicateFeedback = () => new AppError(409, "DUPLICATE_FEEDBACK", "This ticket has already been rated.");
export const tooManyAttempts = (retryAfterSeconds: number) =>
  new AppError(429, "TOO_MANY_ATTEMPTS", "Too many failed sign-ins. Try again in 15 minutes.", { retryAfterSeconds });
export const duplicateCategory = () => new AppError(409, "DUPLICATE_CATEGORY", "A counter with this code, prefix or name already exists.");

/** Express 4 does not catch rejected promises; route them to the error handler. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(notFound());

/** Body-parser failures by `type`: status, code, safe message (I-04). */
const BODY_ERRORS: Record<string, [number, string, string]> = {
  "entity.parse.failed": [400, "VALIDATION_ERROR", "The request body is not valid JSON."],
  "entity.too.large": [413, "PAYLOAD_TOO_LARGE", "The request body must be at most 10 KB."],
  "charset.unsupported": [415, "UNSUPPORTED_MEDIA_TYPE", "The request body charset or encoding is not supported."],
  "encoding.unsupported": [415, "UNSUPPORTED_MEDIA_TYPE", "The request body charset or encoding is not supported."],
};

const sendError = (res: Response, status: number, code: string, message: string, details: Record<string, unknown> = {}) =>
  res.status(status).json({ error: { code, message, details } });

/** One JSON error envelope for every failure; never leaks stack traces or SQL. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) return sendError(res, err.status, err.code, err.message, err.details);
  const known = BODY_ERRORS[err?.type];
  if (known) return sendError(res, ...known);
  // I-04: any other error that already carries a 4xx (a malformed URL, an aborted body) keeps its status.
  const status = Number(err?.status ?? err?.statusCode);
  if (status >= 400 && status < 500) return sendError(res, status, "BAD_REQUEST", "The request is not valid.");
  console.error("Unhandled error:", err instanceof Error ? err.message : err);
  sendError(res, 500, "INTERNAL_ERROR", "Something went wrong.");
};
