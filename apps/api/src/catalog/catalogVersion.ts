import type { RequestHandler, Response } from "express";
import type { Db } from "../db/connection";

export async function getCatalogVersion(db: Db): Promise<number> {
  const rows = await db.query<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'catalog_version'",
  );
  return Number(rows[0]?.value ?? 1);
}

export async function bumpCatalogVersion(db: Db): Promise<number> {
  const rows = await db.query<{ value: string }>(
    `UPDATE settings SET value = (value::int + 1)::text
     WHERE key = 'catalog_version' RETURNING value`,
  );
  const row = rows[0];
  if (!row) throw new Error("catalog_version setting is missing");
  return Number(row.value);
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Bumps the catalog version after every successful write (any non-read
 * method, plus the GET cron jobs) so cached storefront URLs go stale. The bump
 * happens before the response is flushed, so a client that sees the response
 * can immediately fetch the new version.
 */
export function bumpVersionOnWrite(db: Db): RequestHandler {
  return (request, response, next) => {
    const isWrite = !SAFE_METHODS.has(request.method) || request.path.toLowerCase().startsWith("/cron/");
    if (!isWrite) {
      next();
      return;
    }

    const originalEnd = response.end as (...args: unknown[]) => Response;
    let ending = false;
    response.end = function (this: Response, ...args: unknown[]): Response {
      if (ending) return this;
      ending = true;
      if (response.statusCode >= 400) {
        return originalEnd.apply(this, args);
      }
      bumpCatalogVersion(db)
        .catch((error: unknown) => {
          console.error("Failed to bump catalog version", error);
        })
        .then(() => originalEnd.apply(this, args))
        .catch((error: unknown) => {
          // e.g. the socket closed meanwhile; never leave an unhandled rejection
          console.error("Failed to end response after catalog version bump", error);
        });
      return this;
    } as Response["end"];
    next();
  };
}
