import { catalogQuerySchema, type CatalogQuery } from "@mtg-inventory/shared";
import { describe, expect, it } from "vitest";
import type { Db } from "../db/connection";
import { CatalogRepository, lotToCatalogRow } from "../catalog/catalogRepository";
import { normalizeName, type CatalogRow } from "../catalog/scryfallBulk";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { createTestDatabase } from "./testDatabase";

function card(id: string, name: string, overrides: Partial<CatalogRow> = {}): CatalogRow {
  return {
    scryfallId: id,
    oracleId: `oracle-${id}`,
    name,
    nameSearch: normalizeName(name),
    setCode: "mh2",
    setName: "Modern Horizons 2",
    setType: "draft_innovation",
    collectorNumber: "1",
    collectorNumberSort: 1,
    lang: "en",
    rarity: "common",
    colors: [],
    colorIdentity: [],
    manaValue: 2,
    typeLine: "Artifact",
    primaryTypes: ["Artifact"],
    finishes: ["nonfoil"],
    legalFormats: ["modern"],
    imageSmall: null,
    imageNormal: null,
    imageLarge: null,
    releasedAt: "2021-06-18",
    source: "scryfall_bulk",
    ...overrides,
  };
}

const CARDS: CatalogRow[] = [
  card("u", "Counterspell", { colors: ["U"], colorIdentity: ["U"], typeLine: "Instant", primaryTypes: ["Instant"], rarity: "uncommon", manaValue: 2, finishes: ["nonfoil", "foil"] }),
  card("b", "Dark Ritual", { colors: ["B"], colorIdentity: ["B"], typeLine: "Instant", primaryTypes: ["Instant"], setCode: "a25", setName: "Masters 25", manaValue: 1, legalFormats: ["legacy"] }),
  card("ub", "Dimir Signet", { colorIdentity: ["U", "B"], rarity: "uncommon", manaValue: 2 }),
  card("ubr", "Grixis Charm", { colors: ["U", "B", "R"], colorIdentity: ["U", "B", "R"], typeLine: "Instant", primaryTypes: ["Instant"], manaValue: 3, finishes: ["nonfoil", "etched"] }),
  card("r", "Lightning Bolt", { colors: ["R"], colorIdentity: ["R"], typeLine: "Instant", primaryTypes: ["Instant"], setCode: "a25", setName: "Masters 25", manaValue: 1, releasedAt: "2018-03-16" }),
  card("g", "Tarmogoyf", { colors: ["G"], colorIdentity: ["G"], typeLine: "Creature — Lhurgoyf", primaryTypes: ["Creature"], rarity: "mythic", manaValue: 2, releasedAt: "2007-02-02", legalFormats: ["modern", "legacy"] }),
  card("wg", "Selesnya Charm", { colors: ["W", "G"], colorIdentity: ["W", "G"], typeLine: "Instant", primaryTypes: ["Instant"], manaValue: 2 }),
  card("c", "Aether Vial Placeholder", { name: "Æther Vial", nameSearch: normalizeName("Æther Vial"), rarity: "uncommon", manaValue: 1, releasedAt: "2004-02-06" }),
  card("land", "Wasteland", { typeLine: "Land", primaryTypes: ["Land"], rarity: "rare", manaValue: 0, legalFormats: ["legacy"], releasedAt: "1998-03-01" }),
  card("w", "Swords to Plowshares", { colors: ["W"], colorIdentity: ["W"], typeLine: "Instant", primaryTypes: ["Instant"], manaValue: 1, releasedAt: "1993-08-05", legalFormats: ["legacy"] }),
];

interface LotSpec {
  condition?: "NM" | "LP" | "MP" | "HP" | "DMG";
  foilType?: "nonfoil" | "foil" | "etched";
  language?: "en" | "ja";
  qty?: number;
  price: number;
  createdAt?: string;
}

async function addLot(db: Db, scryfallId: string, spec: LotSpec) {
  const lot = await new InventoryRepository(db).create({
    scryfallId,
    oracleId: null,
    tcgplayerId: null,
    cardName: `Card ${scryfallId}`,
    setCode: "mh2",
    setName: "Modern Horizons 2",
    collectorNumber: "1",
    rarity: "common",
    colorIdentity: [],
    imageUris: null,
    condition: spec.condition ?? "NM",
    foilType: spec.foilType ?? "nonfoil",
    language: spec.language ?? "en",
    qty: spec.qty ?? 1,
    buyPricePhpPerCopy: 1,
    purchaseDate: "2026-05-13",
    multiplier: 50,
    notes: null,
  });
  await db.query("UPDATE inventory_lots SET suggested_price_php = $1, created_at = $2 WHERE id = $3", [
    spec.price,
    spec.createdAt ?? "2026-01-01 00:00:00",
    lot.id,
  ]);
  return lot;
}

/**
 * In stock: u (NM 300 + HP 80, newest), ub, ubr, r, w. Out of stock: b, g, wg, c, land.
 */
async function seed() {
  const db = await createTestDatabase();
  const repo = new CatalogRepository(db);
  await repo.upsertMany(CARDS);
  const nm = await addLot(db, "u", { condition: "NM", price: 300, qty: 2, createdAt: "2026-03-01 00:00:00" });
  await addLot(db, "u", { condition: "HP", price: 80, qty: 1, createdAt: "2026-03-02 00:00:00" });
  await addLot(db, "ub", { price: 50, createdAt: "2026-02-01 00:00:00" });
  await addLot(db, "ubr", { price: 120, foilType: "etched", createdAt: "2026-01-15 00:00:00" });
  await addLot(db, "r", { price: 20, createdAt: "2026-01-10 00:00:00" });
  await addLot(db, "w", { price: 200, createdAt: "2026-01-05 00:00:00" });
  // Sold out / empty lots never count.
  const gone = await addLot(db, "b", { price: 10, createdAt: "2026-04-01 00:00:00" });
  await db.query("UPDATE inventory_lots SET qty = 0, is_sold_out = TRUE WHERE id = $1", [gone.id]);
  return { db, repo, nmLot: nm };
}

function q(input: Record<string, unknown> = {}): CatalogQuery {
  return catalogQuerySchema.parse(input);
}

function ids(result: { items: { scryfallId: string }[] }) {
  return result.items.map((i) => i.scryfallId);
}

describe("catalogQuerySchema", () => {
  it("applies defaults", () => {
    expect(q()).toMatchObject({ colorMode: "includes", inStock: true, sort: "newest", page: 1, pageSize: 60 });
  });

  it("accepts comma lists, arrays and string booleans", () => {
    const parsed = q({ colors: "U, B,", finish: ["foil", "etched"], inStock: "0", colorless: "true", multicolor: "1" });
    expect(parsed.colors).toEqual(["U", "B"]);
    expect(parsed.finish).toEqual(["foil", "etched"]);
    expect(parsed.inStock).toBe(false);
    expect(parsed.colorless).toBe(true);
    expect(parsed.multicolor).toBe(true);
    expect(q({ colors: "" }).colors).toBeUndefined();
  });

  it("clamps page and rejects bad page or pageSize", () => {
    expect(q({ page: "500" }).page).toBe(200);
    expect(q({ page: "0" }).page).toBe(1);
    expect(catalogQuerySchema.safeParse({ page: "abc" }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ pageSize: "0" }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ colors: "U,X" }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ q: "x".repeat(101) }).success).toBe(false);
  });
});

describe("CatalogRepository.search", () => {
  it("returns only in-stock cards by default, newest lot first", async () => {
    const { repo } = await seed();
    const result = await repo.search(q());
    expect(ids(result)).toEqual(["u", "ub", "ubr", "r", "w"]);
    expect(result.total).toBe(5);
  });

  it("returns every catalog card when inStock=false, with empty stock fields", async () => {
    const { repo } = await seed();
    const result = await repo.search(q({ inStock: "false" }));
    expect(result.total).toBe(CARDS.length);
    expect(ids(result).slice(0, 5)).toEqual(["u", "ub", "ubr", "r", "w"]);
    const goyf = result.items.find((i) => i.scryfallId === "g");
    expect(goyf).toMatchObject({
      stockQty: 0,
      fromPricePhp: null,
      optionCount: 0,
      conditions: [],
      finishes: [],
      languages: [],
      soleOption: null,
    });
  });

  it("filters colors by each mode", async () => {
    const { repo } = await seed();
    const all = { inStock: "0", sort: "name-asc" };
    expect(ids(await repo.search(q({ ...all, colors: "U,B" })))).toEqual(["ub", "ubr"]);
    expect(ids(await repo.search(q({ ...all, colors: "U,B", colorMode: "atmost" })))).toEqual([
      "u",
      "b",
      "ub",
      "land",
      "c",
    ]);
    expect(ids(await repo.search(q({ ...all, colors: "U,B", colorMode: "exactly" })))).toEqual(["ub"]);
    expect(ids(await repo.search(q({ ...all, colorless: "1" })))).toEqual(["land", "c"]);
    expect(ids(await repo.search(q({ ...all, multicolor: "1" })))).toEqual(["ub", "ubr", "wg"]);
  });

  it("filters by rarity, set, type and format", async () => {
    const { repo } = await seed();
    const all = { inStock: "0", sort: "name-asc" };
    expect(ids(await repo.search(q({ ...all, rarity: "mythic,rare" })))).toEqual(["g", "land"]);
    expect(ids(await repo.search(q({ ...all, set: "a25" })))).toEqual(["b", "r"]);
    expect(ids(await repo.search(q({ ...all, type: "Creature,Land" })))).toEqual(["g", "land"]);
    expect(ids(await repo.search(q({ ...all, format: "legacy" })))).toEqual(["b", "w", "g", "land"]);
  });

  it("narrows lots by condition and price", async () => {
    const { repo, nmLot } = await seed();
    const plain = (await repo.search(q({ q: "counterspell" }))).items[0];
    expect(plain).toMatchObject({ fromPricePhp: 80, optionCount: 2, stockQty: 3, conditions: ["HP", "NM"], soleOption: null });

    const nm = (await repo.search(q({ q: "counterspell", condition: "NM" }))).items[0];
    expect(nm).toMatchObject({ fromPricePhp: 300, optionCount: 1, stockQty: 2, conditions: ["NM"] });
    expect(nm?.soleOption).toEqual({
      inventoryLotId: nmLot.id,
      condition: "NM",
      finish: "nonfoil",
      language: "en",
      qty: 2,
      pricePhp: 300,
    });

    const min = (await repo.search(q({ q: "counterspell", minPrice: "100" }))).items[0];
    expect(min).toMatchObject({ fromPricePhp: 300, optionCount: 1 });

    // A lot-level filter keeps the inner join even when inStock=false.
    expect(ids(await repo.search(q({ inStock: "0", maxPrice: "60", sort: "name-asc" })))).toEqual(["ub", "r"]);
  });

  it("filters finish on lots in stock, and on the catalog otherwise", async () => {
    const { repo } = await seed();
    expect(ids(await repo.search(q({ finish: "etched" })))).toEqual(["ubr"]);
    expect(ids(await repo.search(q({ finish: "foil" })))).toEqual([]);
    expect(ids(await repo.search(q({ inStock: "0", finish: "foil,etched", sort: "name-asc" })))).toEqual(["u", "ubr"]);
  });

  it("counts languages as separate options", async () => {
    const { db, repo } = await seed();
    await addLot(db, "g", { price: 1000, language: "en" });
    const ja = await addLot(db, "g", { price: 900, language: "ja", qty: 3 });
    const goyf = (await repo.search(q({ q: "tarmogoyf" }))).items[0];
    expect(goyf).toMatchObject({ optionCount: 2, languages: ["en", "ja"], fromPricePhp: 900, soleOption: null });

    const jaOnly = (await repo.search(q({ q: "tarmogoyf", maxPrice: "950" }))).items[0];
    expect(jaOnly?.soleOption).toMatchObject({ inventoryLotId: ja.id, language: "ja", qty: 3 });
  });

  it("picks the cheapest lot, with its own qty, for a sole option spread over several lots", async () => {
    const { db, repo } = await seed();
    const cheap = await addLot(db, "g", { price: 1000, qty: 1 });
    await addLot(db, "g", { price: 1100, qty: 4 });
    const goyf = (await repo.search(q({ q: "tarmogoyf" }))).items[0];
    expect(goyf).toMatchObject({ optionCount: 1, stockQty: 5, fromPricePhp: 1000 });
    expect(goyf?.soleOption).toEqual({
      inventoryLotId: cheap.id,
      condition: "NM",
      finish: "nonfoil",
      language: "en",
      qty: 1,
      pricePhp: 1000,
    });
  });

  it("breaks sole-option price ties by most qty", async () => {
    const { db, repo } = await seed();
    await addLot(db, "g", { price: 1000, qty: 1 });
    const larger = await addLot(db, "g", { price: 1000, qty: 3 });
    const goyf = (await repo.search(q({ q: "tarmogoyf" }))).items[0];
    expect(goyf?.soleOption).toMatchObject({ inventoryLotId: larger.id, qty: 3, pricePhp: 1000 });
  });

  it("sorts by price with out-of-stock cards last", async () => {
    const { repo } = await seed();
    const asc = await repo.search(q({ inStock: "0", sort: "price-asc" }));
    expect(ids(asc).slice(0, 5)).toEqual(["r", "ub", "u", "ubr", "w"]);
    expect(asc.items.slice(5).every((i) => i.fromPricePhp === null)).toBe(true);
    const desc = await repo.search(q({ sort: "price-desc" }));
    expect(ids(desc)).toEqual(["w", "ubr", "u", "ub", "r"]);
  });

  it("sorts by name, mana value and release date", async () => {
    const { repo } = await seed();
    expect(ids(await repo.search(q({ sort: "name-desc" })))).toEqual(["w", "r", "ubr", "ub", "u"]);
    expect(ids(await repo.search(q({ sort: "mv-asc" })))).toEqual(["r", "w", "u", "ub", "ubr"]);
    expect(ids(await repo.search(q({ sort: "mv-desc" })))).toEqual(["ubr", "u", "ub", "r", "w"]);
    expect(ids(await repo.search(q({ sort: "release-desc" })))).toEqual(["u", "ub", "ubr", "r", "w"]);
  });

  it("treats search text literally and ignores accents", async () => {
    const { repo } = await seed();
    const all = { inStock: "0" };
    expect((await repo.search(q({ ...all, q: "%" }))).items).toEqual([]);
    expect((await repo.search(q({ ...all, q: "_" }))).items).toEqual([]);
    expect((await repo.search(q({ ...all, q: "\\" }))).items).toEqual([]);
    expect((await repo.search(q({ ...all, q: "o'" }))).items).toEqual([]);
    expect(ids(await repo.search(q({ ...all, q: "aether" })))).toEqual(["c"]);
    expect(ids(await repo.search(q({ ...all, q: "ÆTHER v" })))).toEqual(["c"]);
    expect(ids(await repo.search(q({ ...all, q: "charm", sort: "name-asc" })))).toEqual(["ubr", "wg"]);
  });

  it("includes in-stock cards whose catalog row came from inventory", async () => {
    const { db, repo } = await seed();
    const lot = await addLot(db, "fresh-print", { price: 75, createdAt: "2026-05-01 00:00:00" });
    await repo.insertIfMissing(lotToCatalogRow(lot));
    const result = await repo.search(q());
    expect(ids(result)[0]).toBe("fresh-print");
    expect(result.items[0]).toMatchObject({ name: "Card fresh-print", stockQty: 1, fromPricePhp: 75 });
  });

  it("pages results with a stable total", async () => {
    const { repo } = await seed();
    const first = await repo.search(q({ pageSize: "2" }));
    expect(ids(first)).toEqual(["u", "ub"]);
    expect(first.total).toBe(5);
    const second = await repo.search(q({ pageSize: "2", page: "2" }));
    expect(ids(second)).toEqual(["ubr", "r"]);
    expect(second.total).toBe(5);
    const past = await repo.search(q({ pageSize: "2", page: "9" }));
    expect(past).toEqual({ items: [], total: 5 });
    expect(await repo.search(q({ q: "nothing matches" }))).toEqual({ items: [], total: 0 });
  });
});
