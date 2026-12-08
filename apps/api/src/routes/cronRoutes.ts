import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { asyncHandler } from "../http/asyncHandler";
import type { InventoryService } from "../services/inventoryService";

/**
 * Scheduled jobs. Vercel Cron calls these with
 * "Authorization: Bearer <CRON_SECRET>"; nothing else may.
 * Mounted before the admin sign-in check.
 */
export function cronRoutes(
  inventoryService: InventoryService,
  cronSecret: string | undefined,
): Router {
  const router = Router();

  router.get(
    "/cron/refresh-prices",
    asyncHandler(async (request, response) => {
      if (!isAuthorized(request.headers.authorization, cronSecret)) {
        response.status(401).json({ error: "Unauthorized" });
        return;
      }

      const lots = await inventoryService.refreshPrices();
      const byMatch = (match: string) =>
        lots.filter((lot) => lot.tcgplayerMatch === match).length;
      response.json({
        refreshed: lots.length,
        priced: lots.filter((lot) => lot.suggestedPricePhp !== null).length,
        approximate: byMatch("approximate"),
        unmatched: byMatch("unmatched"),
      });
    }),
  );

  return router;
}

function isAuthorized(header: string | undefined, secret: string | undefined): boolean {
  if (!secret || !header) {
    return false;
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
