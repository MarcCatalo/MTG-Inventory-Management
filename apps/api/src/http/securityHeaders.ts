import type { RequestHandler } from "express";

/** Hardening headers for every API response. */
export function securityHeaders(): RequestHandler {
  return (_request, response, next) => {
    response.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
    });
    next();
  };
}

/** Refuses oversized query strings (414) before any parsing or database work. */
export function rejectLongQueryStrings(maxLength = 2000): RequestHandler {
  return (request, response, next) => {
    const queryIndex = request.originalUrl.indexOf("?");
    const queryLength = queryIndex === -1 ? 0 : request.originalUrl.length - queryIndex - 1;
    if (queryLength > maxLength) {
      response.status(414).json({ error: "Query string too long" });
      return;
    }
    next();
  };
}
