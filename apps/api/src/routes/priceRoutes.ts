import { Router } from "express";
import { asyncHandler } from "../http/asyncHandler";
import type { InventoryService } from "../services/inventoryService";

export function priceRoutes(inventoryService: InventoryService): Router {
  const router = Router();

  router.post(
    "/prices/refresh",
    asyncHandler(async (request, response) => {
      const ids: number[] = Array.isArray(request.body?.inventoryLotIds)
        ? request.body.inventoryLotIds.map(Number)
        : (await inventoryService.listLots()).map((lot) => lot.id);

      const results = [];
      for (const id of ids) {
        results.push(await inventoryService.refreshLotPrice(id));
      }

      response.json({
        updated: results.length,
        lots: results,
      });
    }),
  );

  return router;
}
