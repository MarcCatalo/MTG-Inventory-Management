import { Router } from "express";
import { asyncHandler } from "../http/asyncHandler";
import type { InventoryService } from "../services/inventoryService";

export function priceRoutes(inventoryService: InventoryService): Router {
  const router = Router();

  router.post(
    "/prices/refresh",
    asyncHandler(async (request, response) => {
      const ids: number[] | undefined = Array.isArray(request.body?.inventoryLotIds)
        ? request.body.inventoryLotIds.map(Number)
        : undefined;
      const results = await inventoryService.refreshPrices(ids);

      response.json({
        updated: results.length,
        lots: results,
      });
    }),
  );

  return router;
}
