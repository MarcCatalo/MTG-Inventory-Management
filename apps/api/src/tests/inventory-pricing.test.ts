import { describe, expect, it, vi } from "vitest";
import type { CreateInventoryLotInput } from "@mtg-inventory/shared";
import { createTestDatabase } from "./testDatabase";
import { FakeIdLookup, FakeTcgcsv } from "./fakeTcgcsv";
import { CatalogRepository } from "../catalog/catalogRepository";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { PriceHistoryRepository } from "../repositories/priceHistoryRepository";
import { SettingsRepository } from "../repositories/settingsRepository";
import { InventoryService } from "../services/inventoryService";
import { SettingsService } from "../services/settingsService";
import { TcgcsvPricingService } from "../services/tcgcsvPricingService";

// Profane Tutor, Modern Horizons 2 #401 (Retro Frame). On TCGplayer the
// Normal printing showed Listed Median $4.80 / Market $4.11, as in the fixture.
const profaneTutorRetro: CreateInventoryLotInput = {
  scryfallId: "scryfall-profane-tutor-mh2-401",
  oracleId: "oracle-profane-tutor",
  tcgplayerId: 239410,
  cardName: "Profane Tutor",
  setCode: "mh2",
  setName: "Modern Horizons 2",
  collectorNumber: "401",
  rarity: "rare",
  colorIdentity: ["B"],
  imageUris: null,
  condition: "NM",
  foilType: "nonfoil",
  language: "en",
  qty: 2,
  buyPricePhpPerCopy: 230,
  purchaseDate: "2026-05-13",
  multiplier: 57,
  notes: null,
};

const archaeomancerList: CreateInventoryLotInput = {
  ...profaneTutorRetro,
  scryfallId: "scryfall-archaeomancer-plst",
  oracleId: null,
  tcgplayerId: null,
  cardName: "Archaeomancer",
  setCode: "plst",
  setName: "The List",
  collectorNumber: "M14-43",
  rarity: "common",
  buyPricePhpPerCopy: 15,
};

async function setup(idLookup = new FakeIdLookup()) {
  const db = await createTestDatabase();
  const tcgcsv = new FakeTcgcsv();
  const inventoryRepository = new InventoryRepository(db);
  const priceHistoryRepository = new PriceHistoryRepository(db);
  const settingsService = new SettingsService(new SettingsRepository(db));
  const pricingService = new TcgcsvPricingService(
    inventoryRepository,
    priceHistoryRepository,
    tcgcsv,
    idLookup,
    settingsService,
  );
  const inventoryService = new InventoryService(
    inventoryRepository,
    pricingService,
    priceHistoryRepository,
    new CatalogRepository(db),
  );
  return { inventoryService, priceHistoryRepository, settingsService, tcgcsv };
}

describe("inventory lots", () => {
  it("creates separate acquisition lots with PHP buy price per copy", async () => {
    const { inventoryService } = await setup();

    const first = await inventoryService.createLot(profaneTutorRetro);
    const second = await inventoryService.createLot({
      ...profaneTutorRetro,
      buyPricePhpPerCopy: 150,
      purchaseDate: "2026-05-20",
    });

    expect(first.id).not.toBe(second.id);
    expect(first.tcgplayerMatch).toBe("pending");
    expect(second.buyPricePhpPerCopy).toBe(150);
    expect(await inventoryService.listLots({ includeSoldOut: true })).toHaveLength(2);
  });

  it("still saves the lot when its catalog row cannot be added", async () => {
    const { inventoryService } = await setup();
    const insertSpy = vi
      .spyOn(CatalogRepository.prototype, "insertIfMissing")
      .mockRejectedValueOnce(new Error("catalog down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const lot = await inventoryService.createLot(profaneTutorRetro);

    expect(lot.id).toBeGreaterThan(0);
    expect(await inventoryService.listLots({ includeSoldOut: true })).toHaveLength(1);
    expect(errorSpy).toHaveBeenCalled();
    insertSpy.mockRestore();
    errorSpy.mockRestore();
  });
});

describe("TCGplayer pricing via TCGCSV", () => {
  it("prices a print from its TCGplayer listed median, keeping market for reference", async () => {
    const { inventoryService, priceHistoryRepository } = await setup();
    const lot = await inventoryService.createLot(profaneTutorRetro);

    const priced = await inventoryService.refreshLotPrice(lot.id);

    expect(priced).toMatchObject({
      tcgplayerMatch: "exact",
      tcgplayerProductId: 239410,
      tcgplayerGroupId: 2809,
      listedMedianUsd: 4.8,
      marketPriceUsd: 4.11,
      lowPriceUsd: 3.08,
      suggestedPricePhp: 270, // 4.80 x 57 = 273.60 -> 270
    });
    expect(priced.tcgplayerUrl).toContain("/product/239410/");
    const [entry] = await priceHistoryRepository.listForLot(lot.id);
    expect(entry).toMatchObject({
      provider: "tcgcsv",
      status: "success",
      listedMedianUsd: 4.8,
      marketPriceUsd: 4.11,
      priceBasis: "listed_median",
      conditionPctUsed: 100,
      suggestedPricePhpRaw: 273.6,
      suggestedPricePhpRounded: 270,
      tcgplayerProductId: 239410,
      sourceUpdatedAt: "2026-12-07T20:06:16+0000",
    });
  });

  it("gives each print and finish its own price", async () => {
    const { inventoryService } = await setup();
    const extendedArt = await inventoryService.createLot({
      ...profaneTutorRetro,
      tcgplayerId: 239413,
      collectorNumber: "452",
    });
    const retroFoil = await inventoryService.createLot({
      ...profaneTutorRetro,
      foilType: "foil",
    });
    const retroEtched = await inventoryService.createLot({
      ...profaneTutorRetro,
      foilType: "etched",
      tcgplayerEtchedId: 239429,
    });

    const [ext, foil, etched] = await inventoryService.refreshPrices([
      extendedArt.id,
      retroFoil.id,
      retroEtched.id,
    ]).then((lots) =>
      [extendedArt.id, retroFoil.id, retroEtched.id].map((id) =>
        lots.find((lot) => lot.id === id),
      ),
    );

    expect(ext).toMatchObject({ tcgplayerProductId: 239413, listedMedianUsd: 4.87 });
    expect(foil).toMatchObject({ tcgplayerProductId: 239410, listedMedianUsd: 5.86 });
    // Foil etched is its own TCGplayer product, priced under "Foil".
    expect(etched).toMatchObject({
      tcgplayerMatch: "exact",
      tcgplayerProductId: 239429,
      listedMedianUsd: 6,
      marketPriceUsd: 5.16,
    });
  });

  it("looks up a missing etched product id from Scryfall", async () => {
    const { inventoryService } = await setup(
      new FakeIdLookup({
        [profaneTutorRetro.scryfallId]: { tcgplayerId: 239410, tcgplayerEtchedId: 239429 },
      }),
    );
    const lot = await inventoryService.createLot({ ...profaneTutorRetro, foilType: "etched" });

    const priced = await inventoryService.refreshLotPrice(lot.id);

    expect(priced).toMatchObject({
      tcgplayerMatch: "exact",
      tcgplayerEtchedId: 239429,
      tcgplayerProductId: 239429,
    });
  });

  it("matches The List prints without a TCGplayer id by name, flagged approximate", async () => {
    const { inventoryService } = await setup();
    const lot = await inventoryService.createLot(archaeomancerList);

    const priced = await inventoryService.refreshLotPrice(lot.id);

    expect(priced).toMatchObject({
      tcgplayerMatch: "approximate",
      tcgplayerProductId: 203671,
      tcgplayerGroupId: 2715,
      listedMedianUsd: 0.37,
    });
  });

  it("uses the original set code to tell The List reprints apart", async () => {
    const { inventoryService } = await setup();
    const lot = await inventoryService.createLot({
      ...archaeomancerList,
      cardName: "Evolving Wilds",
      collectorNumber: "RIX-186",
    });

    const priced = await inventoryService.refreshLotPrice(lot.id);

    expect(priced).toMatchObject({ tcgplayerMatch: "approximate", tcgplayerProductId: 496274 });
  });

  it("leaves an ambiguous print unmatched and unpriced instead of guessing", async () => {
    const { inventoryService, priceHistoryRepository } = await setup();
    const lot = await inventoryService.createLot({
      ...archaeomancerList,
      cardName: "Evolving Wilds",
      collectorNumber: "XYZ-999",
    });

    const result = await inventoryService.refreshLotPrice(lot.id);

    expect(result).toMatchObject({
      tcgplayerMatch: "unmatched",
      tcgplayerProductId: null,
      tcgplayerGroupId: 2715,
      listedMedianUsd: null,
      suggestedPricePhp: null,
    });
    const [entry] = await priceHistoryRepository.listForLot(lot.id);
    expect(entry).toMatchObject({ status: "missing_price" });
  });

  it("does not price a known product whose TCGplayer set cannot be found", async () => {
    const { inventoryService } = await setup();
    const lot = await inventoryService.createLot({
      ...profaneTutorRetro,
      setCode: "zzz",
      setName: "Nowhere",
    });

    const result = await inventoryService.refreshLotPrice(lot.id);

    expect(result).toMatchObject({
      tcgplayerMatch: "unmatched",
      tcgplayerProductId: 239410,
      suggestedPricePhp: null,
    });
  });

  it("links a product chosen by the admin and keeps that choice", async () => {
    const { inventoryService } = await setup();
    const lot = await inventoryService.createLot({
      ...archaeomancerList,
      cardName: "Evolving Wilds",
      collectorNumber: "XYZ-999",
    });
    await inventoryService.refreshLotPrice(lot.id);

    const linked = await inventoryService.linkTcgplayerProduct(lot.id, 2715, 202788);
    const refreshed = await inventoryService.refreshLotPrice(lot.id);

    expect(linked).toMatchObject({ tcgplayerMatch: "manual", listedMedianUsd: 0.97 });
    expect(refreshed).toMatchObject({ tcgplayerMatch: "manual", tcgplayerProductId: 202788 });
  });

  it("lists candidate products for linking, likely matches first", async () => {
    const { inventoryService } = await setup();
    const lot = await inventoryService.createLot(archaeomancerList);

    const { group, products } = await inventoryService.tcgplayerCandidates(lot.id);

    expect(group?.groupId).toBe(2715);
    expect(products[0]).toMatchObject({
      productId: 203671,
      number: "81",
      listedMedianUsd: 0.37,
      likelyMatch: true,
    });
  });

  it("applies the condition percentage before the multiplier", async () => {
    const { inventoryService } = await setup();
    const lot = await inventoryService.createLot({ ...profaneTutorRetro, condition: "LP" });

    const priced = await inventoryService.refreshLotPrice(lot.id);

    expect(priced.suggestedPricePhp).toBe(230); // 4.80 x 85% x 57 = 232.56 -> 230
  });

  it("recalculates every lot when condition percentages change", async () => {
    const { inventoryService, settingsService } = await setup();
    const lot = await inventoryService.createLot({ ...profaneTutorRetro, condition: "LP" });
    await inventoryService.refreshLotPrice(lot.id);

    await settingsService.updateSettings({ condition_pct_lp: "50" });
    await inventoryService.recalculateAll();

    expect((await inventoryService.getLot(lot.id)).suggestedPricePhp).toBe(140); // 136.8
  });

  it("records one history entry per TCGCSV update, and a new one when it updates", async () => {
    const { inventoryService, priceHistoryRepository, tcgcsv } = await setup();
    const lot = await inventoryService.createLot(profaneTutorRetro);

    await inventoryService.refreshLotPrice(lot.id);
    await inventoryService.refreshLotPrice(lot.id);
    expect(await priceHistoryRepository.listForLot(lot.id)).toHaveLength(1);

    tcgcsv.lastUpdated = "2026-12-08T20:05:00+0000";
    tcgcsv.setMidPrice(239410, "Normal", 5.1);
    const next = await inventoryService.refreshLotPrice(lot.id);

    const history = await priceHistoryRepository.listForLot(lot.id);
    expect(history).toHaveLength(2);
    expect(next.listedMedianUsd).toBe(5.1);
  });

  it("fetches each set's prices once per refresh", async () => {
    const { inventoryService, tcgcsv } = await setup();
    const a = await inventoryService.createLot(profaneTutorRetro);
    const b = await inventoryService.createLot({ ...profaneTutorRetro, foilType: "foil" });

    await inventoryService.refreshPrices([a.id, b.id]);

    expect(tcgcsv.requests.filter((r) => r === "prices:2809")).toHaveLength(1);
  });

  it("recalculates the selling price when a lot's multiplier is edited", async () => {
    const { inventoryService } = await setup();
    const lot = await inventoryService.createLot(profaneTutorRetro);
    await inventoryService.refreshLotPrice(lot.id);

    const updated = await inventoryService.updateLot(lot.id, { multiplier: 60 });

    expect(updated.multiplier).toBe(60);
    expect(updated.suggestedPricePhp).toBe(290); // 4.80 x 60 = 288 -> 290
  });

  it("applies one multiplier to every lot and recalculates prices", async () => {
    const { inventoryService } = await setup();
    const priced = await inventoryService.createLot(profaneTutorRetro);
    await inventoryService.refreshLotPrice(priced.id);
    const unpriced = await inventoryService.createLot({ ...profaneTutorRetro, multiplier: 50 });

    const count = await inventoryService.applyMultiplierToAll(50);

    expect(count).toBe(2);
    const pricedAfter = await inventoryService.getLot(priced.id);
    const unpricedAfter = await inventoryService.getLot(unpriced.id);
    expect(pricedAfter).toMatchObject({ multiplier: 50, suggestedPricePhp: 240 });
    expect(unpricedAfter).toMatchObject({ multiplier: 50, suggestedPricePhp: null });
  });
});
