/**
 * An error whose message is safe to show the caller, with the HTTP status to answer with.
 * Use it for expected business-rule failures (not found, not enough stock); anything else
 * stays a generic 500 so internals never leak.
 */
export class HttpError extends Error {
  constructor(
    readonly httpStatus: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const notFound = (message: string) => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);
