import { createInventoryLotSchema } from "@mtg-inventory/shared";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../http/asyncHandler";
import type { InventoryService } from "../services/inventoryService";

export function inventoryRoutes(inventoryService: InventoryService): Router {
  const router = Router();

  router.get(
    "/inventory",
    asyncHandler(async (request, response) => {
      response.json({
        lots: await inventoryService.listLots({
          includeSoldOut: request.query.includeSoldOut === "true",
        }),
      });
    }),
  );

  router.post(
    "/inventory",
    asyncHandler(async (request, response) => {
      const input = createInventoryLotSchema.parse(request.body);
      const lot = await inventoryService.createLot(input);
      response.status(201).json({
        lot: await inventoryService.refreshLotPrice(lot.id),
      });
    }),
  );

  router.post(
    "/inventory/apply-multiplier",
    asyncHandler(async (request, response) => {
      const { multiplier } = z
        .object({ multiplier: z.number().min(0) })
        .parse(request.body);
      response.json({
        updated: await inventoryService.applyMultiplierToAll(multiplier),
      });
    }),
  );

  router.get(
    "/inventory/:id",
    asyncHandler(async (request, response) => {
      response.json({ lot: await inventoryService.getLot(Number(request.params.id)) });
    }),
  );

  router.patch(
    "/inventory/:id",
    asyncHandler(async (request, response) => {
      response.json({
        lot: await inventoryService.updateLot(Number(request.params.id), request.body),
      });
    }),
  );

  router.delete(
    "/inventory/:id",
    asyncHandler(async (request, response) => {
      await inventoryService.deleteLot(Number(request.params.id));
      response.status(204).send();
    }),
  );

  router.post(
    "/inventory/:id/refresh-price",
    asyncHandler(async (request, response) => {
      response.json({
        lot: await inventoryService.refreshLotPrice(Number(request.params.id)),
      });
    }),
  );

  return router;
}
