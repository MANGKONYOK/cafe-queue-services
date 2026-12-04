import type { RequestHandler } from "express";

/** I-16: the client is one same-origin bundle, so everything but `self` is refused, and no site may frame it. */
const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const securityHeaders =
  (isProduction: boolean): RequestHandler =>
  (_req, res, next) => {
    res.set({
      "Content-Security-Policy": CSP,
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Opener-Policy": "same-origin",
    });
    if (isProduction) res.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    next();
  };
