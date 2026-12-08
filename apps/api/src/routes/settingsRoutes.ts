import { Router } from "express";
import { asyncHandler } from "../http/asyncHandler";
import type { InventoryService } from "../services/inventoryService";
import type { SettingsService } from "../services/settingsService";

export function settingsRoutes(
  settingsService: SettingsService,
  inventoryService: InventoryService,
): Router {
  const router = Router();

  router.get(
    "/settings",
    asyncHandler(async (_request, response) => {
      response.json(await settingsService.getSettings());
    }),
  );

  router.patch(
    "/settings",
    asyncHandler(async (request, response) => {
      const before = await settingsService.getSettings();
      const after = await settingsService.updateSettings(request.body);
      const conditionPctChanged = (Object.keys(after) as Array<keyof typeof after>).some(
        (key) => key.startsWith("condition_pct_") && before[key] !== after[key],
      );
      if (conditionPctChanged) {
        await inventoryService.recalculateAll();
      }
      response.json(after);
    }),
  );

  return router;
}
