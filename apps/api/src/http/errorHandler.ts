import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "./httpError";

function clientErrorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
  const code = typeof status === "number" ? status : statusCode;
  return typeof code === "number" && code >= 400 && code <= 499 ? code : null;
}

/**
 * Validation errors keep their specific message (400); anything else is logged
 * server-side and answered with a generic 500 so internals never leak.
 */
export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof ZodError) {
    response.status(400).json({ error: error.issues[0]?.message ?? "Invalid request" });
    return;
  }
  // Expected business-rule failures carry a message written to be shown.
  if (error instanceof HttpError) {
    response.status(error.httpStatus).json({ error: error.message });
    return;
  }
  // Body-parser and similar client errors carry a 4xx status; answer with a fixed safe message.
  const status = clientErrorStatus(error);
  if (status) {
    const message =
      status === 400 ? "Invalid request body" : status === 413 ? "Payload too large" : "Bad request";
    response.status(status).json({ error: message });
    return;
  }
  console.error(error);
  response.status(500).json({ error: "Something went wrong" });
};
