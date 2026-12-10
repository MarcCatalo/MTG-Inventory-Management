import { catalogQuerySchema, CATALOG_MAX_PAGE, type CatalogPage } from "@mtg-inventory/shared";
import { Router, type Response } from "express";
import type { CatalogRepository } from "../catalog/catalogRepository";
import { getCatalogVersion } from "../catalog/catalogVersion";
import type { Db } from "../db/connection";
import { asyncHandler } from "../http/asyncHandler";

const META_CACHE = "public, s-maxage=30, stale-while-revalidate=300";
const IMMUTABLE_CACHE = "public, s-maxage=31536000, immutable";

/**
 * Responses for the current catalog version are cached for a year (the version is part of the
 * URL and every write bumps it); a stale, missing or malformed `v` gets the same body uncached.
 */
function setVersionedCache(response: Response, requested: unknown, version: number) {
  const isCurrent = typeof requested === "string" && /^\d+$/.test(requested) && Number(requested) === version;
  response.set("Cache-Control", isCurrent ? IMMUTABLE_CACHE : "no-store");
}

/** Public storefront endpoints (no sign-in). */
export function catalogRoutes(repository: CatalogRepository, db: Db): Router {
  const router = Router();

  router.get(
    "/catalog/meta",
    asyncHandler(async (_request, response) => {
      const [version, meta] = await Promise.all([getCatalogVersion(db), repository.getMeta()]);
      response.set("Cache-Control", META_CACHE).json({ ...meta, version });
    }),
  );

  router.get(
    "/catalog/cards/:scryfallId",
    asyncHandler(async (request, response) => {
      const version = await getCatalogVersion(db);
      const detail = await repository.getDetail(String(request.params.scryfallId));
      if (!detail) {
        response.status(404).json({ error: "Card not found" });
        return;
      }
      setVersionedCache(response, request.query.v, version);
      response.json({ ...detail, version });
    }),
  );

  router.get(
    "/catalog",
    asyncHandler(async (request, response) => {
      const parsed = catalogQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        response.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid query" });
        return;
      }
      const query = parsed.data;
      const version = await getCatalogVersion(db);
      const { items, total } = await repository.search(query);
      const page: CatalogPage = {
        items,
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.min(CATALOG_MAX_PAGE, Math.ceil(total / query.pageSize))),
        version,
      };
      setVersionedCache(response, request.query.v, version);
      response.json(page);
    }),
  );

  return router;
}
