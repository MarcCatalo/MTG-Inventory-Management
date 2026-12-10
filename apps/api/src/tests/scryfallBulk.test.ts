import { describe, expect, it } from "vitest";
import {
  isCatalogPrinting,
  normalizeName,
  toCatalogRow,
  type ScryfallBulkCard,
} from "../catalog/scryfallBulk";
import sample from "./fixtures/scryfall-bulk-sample.json";

const cards = sample as unknown as ScryfallBulkCard[];

function byName(name: string): ScryfallBulkCard {
  const card = cards.find((c) => c.name === name);
  if (!card) throw new Error(`fixture missing ${name}`);
  return card;
}

describe("isCatalogPrinting", () => {
  it("keeps exactly the normal, DFC and Æther cards", () => {
    const kept = cards.filter(isCatalogPrinting).map((c) => c.name);
    expect(cards).toHaveLength(8);
    expect(kept).toEqual(["Test Human", "Delver Test // Insectile Test", "Æther Vial"]);
  });
});

describe("isCatalogPrinting set_type", () => {
  it("rejects a card whose only disqualifier is set_type memorabilia", () => {
    const base = byName("Test Human");
    expect(isCatalogPrinting(base)).toBe(true);
    expect(isCatalogPrinting({ ...base, set_type: "memorabilia" })).toBe(false);
  });
});

describe("toCatalogRow", () => {
  it("uses the front face image for a DFC without top-level images", () => {
    const dfc = byName("Delver Test // Insectile Test");
    expect(dfc.image_uris).toBeUndefined();
    const row = toCatalogRow(dfc);
    expect(row.imageNormal).toBe(dfc.card_faces?.[0]?.image_uris?.normal);
    expect(row.imageNormal).not.toBeNull();
    expect(row.typeLine).toBe("Creature — Human Wizard");
    expect(row.primaryTypes).toEqual(["Creature"]);
  });

  it("derives primary types from the front-face type line", () => {
    const row = toCatalogRow(byName("Test Memorabilia"));
    expect(row.primaryTypes).toEqual(["Artifact", "Creature"]);
    expect(toCatalogRow(byName("Test Human")).primaryTypes).toEqual(["Creature"]);
  });

  it("keeps only legal and restricted formats", () => {
    const row = toCatalogRow(byName("Test Human"));
    expect(row.legalFormats.sort()).toEqual(["legacy", "modern", "vintage"]);
  });

  it("maps collector number sort keys", () => {
    const base = byName("Test Human");
    const sort = (n: string) => toCatalogRow({ ...base, collector_number: n }).collectorNumberSort;
    expect(sort("181s")).toBe(181);
    expect(sort("★12")).toBe(12);
    expect(sort("A")).toBeNull();
  });

  it("maps scalar fields and defaults source", () => {
    const row = toCatalogRow(byName("Test Human"));
    expect(row).toMatchObject({
      setCode: "tst",
      setType: "expansion",
      lang: "en",
      manaValue: 2,
      releasedAt: "2021-06-18",
      nameSearch: "test human",
      source: "scryfall_bulk",
      colors: ["W"],
    });
    expect(toCatalogRow(byName("Test Human"), "inventory").source).toBe("inventory");
  });
});

describe("normalizeName", () => {
  it("folds ligatures, diacritics and whitespace", () => {
    expect(normalizeName("Æther  Vial")).toBe("aether vial");
    expect(normalizeName("Lim-Dûl's Vault")).toBe("lim-dul's vault");
  });
});
