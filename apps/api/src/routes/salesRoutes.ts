import { createSaleSchema } from "@mtg-inventory/shared";
import { Router } from "express";
import { asyncHandler } from "../http/asyncHandler";
import type { SalesService } from "../services/salesService";

export function salesRoutes(salesService: SalesService): Router {
  const router = Router();

  router.get(
    "/sales",
    asyncHandler(async (_request, response) => {
      response.json({ sales: await salesService.listSales() });
    }),
  );

  router.post(
    "/sales",
    asyncHandler(async (request, response) => {
      response.status(201).json({
        sale: await salesService.createSale(createSaleSchema.parse(request.body)),
      });
    }),
  );

  return router;
}
