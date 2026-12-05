import { Router } from "express";
import { asyncHandler } from "../http/asyncHandler";
import type { SettingsService } from "../services/settingsService";

export function settingsRoutes(settingsService: SettingsService): Router {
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
      response.json(await settingsService.updateSettings(request.body));
    }),
  );

  return router;
}
