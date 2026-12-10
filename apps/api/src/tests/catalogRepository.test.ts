import { describe, expect, it } from "vitest";
import { CatalogRepository } from "../catalog/catalogRepository";
import { bumpCatalogVersion, getCatalogVersion } from "../catalog/catalogVersion";
import type { CatalogRow } from "../catalog/scryfallBulk";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { createTestDatabase } from "./testDatabase";

function row(id: string, overrides: Partial<CatalogRow> = {}): CatalogRow {
  return {
    scryfallId: id,
    oracleId: `oracle-${id}`,
    name: `Card ${id}`,
    nameSearch: `card ${id}`,
    setCode: "mh2",
    setName: "Modern Horizons 2",
    setType: "draft_innovation",
    collectorNumber: "1",
    collectorNumberSort: 1,
    lang: "en",
    rarity: "rare",
    colors: ["U"],
    colorIdentity: ["U"],
    manaValue: 2,
    typeLine: "Instant",
    primaryTypes: ["Instant"],
    finishes: ["nonfoil", "foil"],
    legalFormats: ["modern"],
    imageSmall: null,
    imageNormal: "https://img/n.jpg",
    imageLarge: null,
    releasedAt: "2021-06-18",
    source: "scryfall_bulk",
    ...overrides,
  };
}

function lotInput(scryfallId: string, qty: number) {
  return {
    scryfallId,
    oracleId: null,
    tcgplayerId: null,
    cardName: "Counterspell",
    setCode: "mh2",
    setName: "Modern Horizons 2",
    collectorNumber: "267",
    rarity: "uncommon",
    colorIdentity: ["U"],
    imageUris: null,
    condition: "NM" as const,
    foilType: "nonfoil" as const,
    language: "en" as const,
    qty,
    buyPricePhpPerCopy: 100,
    purchaseDate: "2026-05-13",
    multiplier: 50,
    notes: null,
  };
}

describe("CatalogRepository", () => {
  it("upserts rows and overwrites on conflict", async () => {
    const db = await createTestDatabase();
    const repo = new CatalogRepository(db);

    expect(await repo.upsertMany([])).toBe(0);
    expect(await repo.upsertMany([row("a"), row("b")])).toBe(2);
    expect(await repo.upsertMany([row("a", { name: "Renamed" })])).toBe(1);

    const rows = await db.query<{ scryfall_id: string; name: string; source: string; colors: string[] }>(
      "SELECT scryfall_id, name, source, colors FROM catalog_cards ORDER BY scryfall_id",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ scryfall_id: "a", name: "Renamed", source: "scryfall_bulk", colors: ["U"] });
    expect(rows[1]?.name).toBe("Card b");
  });

  it("promotes an inventory-sourced row to scryfall_bulk on upsert", async () => {
    const db = await createTestDatabase();
    const repo = new CatalogRepository(db);
    await repo.insertIfMissing(row("a", { source: "inventory" }));
    await repo.upsertMany([row("a")]);
    const [r] = await db.query<{ source: string }>("SELECT source FROM catalog_cards");
    expect(r?.source).toBe("scryfall_bulk");
  });

  it("insertIfMissing leaves an existing row untouched", async () => {
    const db = await createTestDatabase();
    const repo = new CatalogRepository(db);
    await repo.upsertMany([row("a")]);
    await repo.insertIfMissing(row("a", { name: "Other", source: "inventory" }));
    await repo.insertIfMissing(row("c", { source: "inventory" }));

    const rows = await db.query<{ scryfall_id: string; name: string; source: string }>(
      "SELECT scryfall_id, name, source FROM catalog_cards ORDER BY scryfall_id",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: "Card a", source: "scryfall_bulk" });
    expect(rows[1]).toMatchObject({ scryfall_id: "c", source: "inventory" });
  });

  it("finds in-stock inventory ids lacking a bulk catalog row", async () => {
    const db = await createTestDatabase();
    const repo = new CatalogRepository(db);
    const inventory = new InventoryRepository(db);

    await inventory.create(lotInput("missing", 2));
    await inventory.create(lotInput("stub", 1));
    await inventory.create(lotInput("covered", 1));
    const soldOut = await inventory.create(lotInput("sold", 1));
    await db.query("UPDATE inventory_lots SET qty = 0, is_sold_out = TRUE WHERE id = $1", [soldOut.id]);
    await repo.insertIfMissing(row("stub", { source: "inventory" }));
    await repo.upsertMany([row("covered")]);

    expect(await repo.findInventoryIdsNeedingBackfill()).toEqual(["missing", "stub"]);
  });
});

describe("catalog version", () => {
  it("bumps atomically and reads back", async () => {
    const db = await createTestDatabase();
    expect(await getCatalogVersion(db)).toBe(1);
    expect(await bumpCatalogVersion(db)).toBe(2);
    expect(await bumpCatalogVersion(db)).toBe(3);
    expect(await getCatalogVersion(db)).toBe(3);
  });
});
