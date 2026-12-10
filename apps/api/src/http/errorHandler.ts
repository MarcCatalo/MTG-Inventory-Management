import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";

/**
 * Validation errors keep their specific message (400); anything else is logged
 * server-side and answered with a generic 500 so internals never leak.
 */
export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof ZodError) {
    response.status(400).json({ error: error.issues[0]?.message ?? "Invalid request" });
    return;
  }
  console.error(error);
  response.status(500).json({ error: "Something went wrong" });
};
