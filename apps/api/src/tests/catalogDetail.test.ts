import { describe, expect, it } from "vitest";
import { CatalogRepository } from "../catalog/catalogRepository";
import { addLot, card } from "./catalogTestHelpers";
import { createTestDatabase } from "./testDatabase";

async function seed() {
  const db = await createTestDatabase();
  const repo = new CatalogRepository(db);
  await repo.upsertMany([
    card("a1", "Counterspell", {
      oracleId: "o-counter",
      typeLine: "Instant",
      primaryTypes: ["Instant"],
      colorIdentity: ["U"],
      manaValue: 2,
      imageLarge: "large.png",
      legalFormats: ["modern", "legacy"],
      releasedAt: "2021-06-18",
    }),
    card("a2", "Counterspell", { oracleId: "o-counter", setCode: "a25", setName: "Masters 25", releasedAt: "2018-03-16" }),
    card("a3", "Counterspell", { oracleId: "o-counter", setCode: "old", setName: "Old Set", releasedAt: "1999-01-01" }),
    card("solo", "No Oracle", { oracleId: null, setCode: "zzz", setName: "Zed", releasedAt: null, primaryTypes: ["Land"], rarity: "rare" }),
  ]);
  const nm = await addLot(db, "a1", { condition: "NM", price: 300, qty: 2 });
  const ja = await addLot(db, "a1", { condition: "LP", language: "ja", price: 80 });
  const gone = await addLot(db, "a1", { price: 5 });
  await db.query("UPDATE inventory_lots SET qty = 0, is_sold_out = TRUE WHERE id = $1", [gone.id]);
  await addLot(db, "a2", { price: 40, createdAt: "2026-02-01 00:00:00" });
  return { repo, nm, ja };
}

describe("CatalogRepository.getDetail", () => {
  it("returns every in-stock lot as an option, cheapest first, with language", async () => {
    const { repo, nm, ja } = await seed();
    const detail = await repo.getDetail("a1");
    expect(detail?.options).toEqual([
      { inventoryLotId: ja.id, condition: "LP", finish: "nonfoil", language: "ja", qty: 1, pricePhp: 80 },
      { inventoryLotId: nm.id, condition: "NM", finish: "nonfoil", language: "en", qty: 2, pricePhp: 300 },
    ]);
    expect(detail?.card).toMatchObject({
      scryfallId: "a1",
      typeLine: "Instant",
      manaValue: 2,
      colorIdentity: ["U"],
      legalFormats: ["modern", "legacy"],
      imageLarge: "large.png",
      releasedAt: "2021-06-18",
      stockQty: 3,
      fromPricePhp: 80,
      optionCount: 2,
      languages: ["en", "ja"],
      soleOption: null,
    });
  });

  it("returns an out-of-stock card with no options", async () => {
    const { repo } = await seed();
    const detail = await repo.getDetail("a3");
    expect(detail?.options).toEqual([]);
    expect(detail?.card).toMatchObject({ stockQty: 0, fromPricePhp: null, optionCount: 0, releasedAt: "1999-01-01" });
  });

  it("returns null for an unknown id", async () => {
    const { repo } = await seed();
    expect(await repo.getDetail("nope")).toBeNull();
  });

  it("lists every other printing with the same oracle id, in-stock first", async () => {
    const { repo } = await seed();
    const detail = await repo.getDetail("a1");
    expect(detail?.otherPrintings.map((p) => p.scryfallId)).toEqual(["a2", "a3"]);
    expect(detail?.otherPrintingCount).toBe(2);
    expect(detail?.otherPrintings[1]).toMatchObject({ stockQty: 0, fromPricePhp: null });
    expect(detail?.otherPrintings[0]).toMatchObject({ stockQty: 1, fromPricePhp: 40 });
  });

  it("has no other printings when oracle id is null", async () => {
    const { repo } = await seed();
    const detail = await repo.getDetail("solo");
    expect(detail?.otherPrintings).toEqual([]);
    expect(detail?.card.releasedAt).toBeNull();
  });
});

describe("CatalogRepository.getMeta", () => {
  it("returns sets newest first, distinct types, rarities and the fixed formats", async () => {
    const { repo } = await seed();
    const meta = await repo.getMeta();
    expect(meta.sets).toEqual([
      { code: "mh2", name: "Modern Horizons 2", releasedAt: "2021-06-18" },
      { code: "a25", name: "Masters 25", releasedAt: "2018-03-16" },
      { code: "old", name: "Old Set", releasedAt: "1999-01-01" },
      { code: "zzz", name: "Zed", releasedAt: null },
    ]);
    expect(meta.types).toEqual(["Artifact", "Instant", "Land"]);
    expect(meta.rarities).toEqual(["common", "rare"]);
    expect(meta.formats).toEqual(["commander", "modern", "standard", "pioneer", "legacy", "vintage", "pauper"]);
  });
});
