import cors from "cors";
import express from "express";
import type { Db } from "./db/connection";
import { CatalogRepository } from "./catalog/catalogRepository";
import { bumpVersionOnWrite } from "./catalog/catalogVersion";
import { ScryfallClient } from "./providers/scryfallClient";
import { TcgcsvClient, type TcgcsvSource } from "./providers/tcgcsvClient";
import { InventoryRepository } from "./repositories/inventoryRepository";
import { PriceHistoryRepository } from "./repositories/priceHistoryRepository";
import { SalesRepository } from "./repositories/salesRepository";
import { requireAdmin, type TokenVerifier } from "./http/auth";
import { catalogRoutes } from "./routes/catalogRoutes";
import { cronRoutes } from "./routes/cronRoutes";
import { healthRoutes } from "./routes/healthRoutes";
import { cardRoutes } from "./routes/cardRoutes";
import { inventoryRoutes } from "./routes/inventoryRoutes";
import { priceRoutes } from "./routes/priceRoutes";
import { salesRoutes } from "./routes/salesRoutes";
import { settingsRoutes } from "./routes/settingsRoutes";
import { SettingsRepository } from "./repositories/settingsRepository";
import { InventoryService } from "./services/inventoryService";
import { TcgcsvPricingService } from "./services/tcgcsvPricingService";
import type { TcgplayerIdLookup } from "./services/tcgplayerMatcher";
import { SalesService } from "./services/salesService";
import { SettingsService } from "./services/settingsService";

export interface AppAuth {
  verifyToken: TokenVerifier;
  adminEmails: Set<string>;
  /** Shared secret Vercel Cron sends; scheduled jobs are refused without it. */
  cronSecret?: string;
}

export interface AppDependencies {
  /** Price data source; tests pass a fixture-backed fake. */
  tcgcsv?: TcgcsvSource;
  /** Where missing TCGplayer ids are looked up; defaults to Scryfall. */
  idLookup?: TcgplayerIdLookup;
}

export function createApp(db: Db, auth: AppAuth, dependencies: AppDependencies = {}) {
  const app = express();
  const settingsService = new SettingsService(new SettingsRepository(db));
  const inventoryRepository = new InventoryRepository(db);
  const priceHistoryRepository = new PriceHistoryRepository(db);
  const salesRepository = new SalesRepository(db);
  const scryfallClient = new ScryfallClient();
  const pricingService = new TcgcsvPricingService(
    inventoryRepository,
    priceHistoryRepository,
    dependencies.tcgcsv ?? new TcgcsvClient(),
    dependencies.idLookup ?? scryfallClient,
    settingsService,
  );
  const catalogRepository = new CatalogRepository(db);
  const inventoryService = new InventoryService(
    inventoryRepository,
    pricingService,
    priceHistoryRepository,
    catalogRepository,
  );
  const salesService = new SalesService(inventoryRepository, salesRepository);

  app.use(
    cors({
      origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/],
    }),
  );
  app.use(express.json());
  // Public: health check and the customer storefront catalog.
  app.use("/api", healthRoutes());
  app.use("/api", catalogRoutes(catalogRepository, db));
  // Every write below (admin edits, sales, cron jobs) bumps the catalog version.
  app.use("/api", bumpVersionOnWrite(db));
  // Scheduled jobs authenticate with CRON_SECRET instead of a user sign-in.
  app.use("/api", cronRoutes(inventoryService, auth.cronSecret));

  // Everything below requires a signed-in admin.
  app.use("/api", requireAdmin(auth.verifyToken, auth.adminEmails));
  app.use("/api", cardRoutes(scryfallClient));
  app.use("/api", inventoryRoutes(inventoryService));
  app.use("/api", priceRoutes(inventoryService));
  app.use("/api", salesRoutes(salesService));
  app.use("/api", settingsRoutes(settingsService, inventoryService));

  app.use(
    (
      error: unknown,
      _request: express.Request,
      response: express.Response,
      _next: express.NextFunction,
    ) => {
      const message = error instanceof Error ? error.message : "Unknown error";
      response.status(500).json({ error: message });
    },
  );

  return app;
}
