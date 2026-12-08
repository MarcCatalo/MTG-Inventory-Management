import { describe, expect, it } from "vitest";
import type { CreateInventoryLotInput } from "@mtg-inventory/shared";
import { createTestDatabase } from "./testDatabase";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { PriceHistoryRepository } from "../repositories/priceHistoryRepository";
import { InventoryService } from "../services/inventoryService";
import { PricingService, type CardPriceProvider } from "../services/pricingService";

const baseLotInput: CreateInventoryLotInput = {
  scryfallId: "scryfall-lightning-bolt-m20-154",
  oracleId: "oracle-lightning-bolt",
  tcgplayerId: 12345,
  cardName: "Lightning Bolt",
  setCode: "m20",
  setName: "Core Set 2020",
  collectorNumber: "154",
  rarity: "common",
  colorIdentity: ["R"],
  imageUris: {
    small: "https://cards.scryfall.io/small/front/example.jpg",
    normal: "https://cards.scryfall.io/normal/front/example.jpg",
  },
  condition: "NM",
  foilType: "nonfoil",
  language: "en",
  qty: 4,
  buyPricePhpPerCopy: 120,
  purchaseDate: "2026-05-13",
  multiplier: 57,
  notes: "first lot",
};

async function createServices(provider: CardPriceProvider) {
  const db = await createTestDatabase();
  const inventoryRepository = new InventoryRepository(db);
  const priceHistoryRepository = new PriceHistoryRepository(db);
  const pricingService = new PricingService(
    inventoryRepository,
    priceHistoryRepository,
    provider,
  );
  const inventoryService = new InventoryService(
    inventoryRepository,
    pricingService,
  );

  return {
    inventoryService,
    priceHistoryRepository,
  };
}

describe("inventory lots and price snapshots", () => {
  it("creates separate acquisition lots with PHP buy price per copy", async () => {
    const { inventoryService } = await createServices(new MissingPriceProvider());

    const first = await inventoryService.createLot(baseLotInput);
    const second = await inventoryService.createLot({
      ...baseLotInput,
      buyPricePhpPerCopy: 150,
      purchaseDate: "2026-05-20",
      notes: "second lot",
    });

    expect(first.id).not.toBe(second.id);
    expect(first.buyPricePhpPerCopy).toBe(120);
    expect(second.buyPricePhpPerCopy).toBe(150);
    expect(await inventoryService.listLots({ includeSoldOut: true })).toHaveLength(2);
  });

  it("stores missing Scryfall price snapshots without treating missing price as zero", async () => {
    const { inventoryService, priceHistoryRepository } = await createServices(
      new MissingPriceProvider(),
    );
    const lot = await inventoryService.createLot(baseLotInput);

    const refreshed = await inventoryService.refreshLotPrice(lot.id);
    const history = await priceHistoryRepository.listForLot(lot.id);

    expect(refreshed.marketPriceUsd).toBeNull();
    expect(refreshed.suggestedPricePhp).toBeNull();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      inventoryLotId: lot.id,
      provider: "scryfall",
      status: "missing_price",
      marketPriceUsd: null,
      suggestedPricePhpRounded: null,
    });
  });

  it("refreshes price history with raw and rounded PHP values", async () => {
    const { inventoryService, priceHistoryRepository } = await createServices(
      new FixedPriceProvider(6.25),
    );
    const lot = await inventoryService.createLot(baseLotInput);

    const refreshed = await inventoryService.refreshLotPrice(lot.id);
    const history = await priceHistoryRepository.listForLot(lot.id);

    expect(refreshed.marketPriceUsd).toBe(6.25);
    expect(refreshed.suggestedPricePhp).toBe(360);
    expect(history[0]).toMatchObject({
      inventoryLotId: lot.id,
      provider: "scryfall",
      status: "success",
      marketPriceUsd: 6.25,
      multiplierUsed: 57,
      suggestedPricePhpRaw: 356.25,
      suggestedPricePhpRounded: 360,
    });
  });

  it("recalculates the selling price when a lot's multiplier is edited", async () => {
    const { inventoryService } = await createServices(new FixedPriceProvider(6.25));
    const lot = await inventoryService.createLot(baseLotInput);
    await inventoryService.refreshLotPrice(lot.id);

    const updated = await inventoryService.updateLot(lot.id, { multiplier: 60 });

    expect(updated.multiplier).toBe(60);
    expect(updated.suggestedPricePhp).toBe(380); // 6.25 x 60 = 375 -> 380
  });

  it("applies one multiplier to every lot and recalculates prices", async () => {
    const { inventoryService } = await createServices(new FixedPriceProvider(6.25));
    const priced = await inventoryService.createLot(baseLotInput);
    await inventoryService.refreshLotPrice(priced.id);
    const unpriced = await inventoryService.createLot({ ...baseLotInput, multiplier: 50 });

    const count = await inventoryService.applyMultiplierToAll(56);

    expect(count).toBe(2);
    const pricedAfter = await inventoryService.getLot(priced.id);
    const unpricedAfter = await inventoryService.getLot(unpriced.id);
    expect(pricedAfter.multiplier).toBe(56);
    expect(pricedAfter.suggestedPricePhp).toBe(350); // 6.25 x 56 = 350
    expect(unpricedAfter.multiplier).toBe(56);
    expect(unpricedAfter.suggestedPricePhp).toBeNull();
  });
});

class FixedPriceProvider implements CardPriceProvider {
  readonly provider = "scryfall";
  readonly providerLabel = "Scryfall / TCGPlayer listed median";
  readonly priceMetric = "tcgplayer_listed_median";

  constructor(private readonly marketPriceUsd: number) {}

  async getMarketPriceUsd() {
    return { marketPriceUsd: this.marketPriceUsd };
  }
}

class MissingPriceProvider implements CardPriceProvider {
  readonly provider = "scryfall";
  readonly providerLabel = "Scryfall / TCGPlayer listed median";
  readonly priceMetric = "tcgplayer_listed_median";

  async getMarketPriceUsd() {
    return {
      marketPriceUsd: null,
      errorMessage: "No Scryfall price for selected foil type",
    };
  }
}
