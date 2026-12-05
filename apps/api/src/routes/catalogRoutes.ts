import type { CatalogLot, InventoryLot } from "@mtg-inventory/shared";
import { Router } from "express";
import { asyncHandler } from "../http/asyncHandler";
import type { InventoryService } from "../services/inventoryService";

export function toCatalogLot(lot: InventoryLot): CatalogLot {
  return {
    id: lot.id,
    scryfallId: lot.scryfallId,
    cardName: lot.cardName,
    setCode: lot.setCode,
    setName: lot.setName,
    collectorNumber: lot.collectorNumber,
    rarity: lot.rarity,
    colorIdentity: lot.colorIdentity,
    imageUris: lot.imageUris,
    condition: lot.condition,
    foilType: lot.foilType,
    language: lot.language,
    qty: lot.qty,
    isSoldOut: lot.isSoldOut,
    // Same selling price the storefront showed before: suggested, else cost.
    pricePhp: lot.suggestedPricePhp ?? lot.buyPricePhpPerCopy,
    createdAt: lot.createdAt,
  };
}

/** Public storefront endpoints (no sign-in). */
export function catalogRoutes(inventoryService: InventoryService): Router {
  const router = Router();

  router.get(
    "/catalog",
    asyncHandler(async (_request, response) => {
      const lots = await inventoryService.listLots({ includeSoldOut: true });
      response.json({ lots: lots.map(toCatalogLot) });
    }),
  );

  return router;
}
