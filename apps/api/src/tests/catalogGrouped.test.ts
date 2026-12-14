import { catalogQuerySchema } from "@mtg-inventory/shared";
import { describe, expect, it } from "vitest";
import { CatalogRepository } from "../catalog/catalogRepository";
import { addLot, card } from "./catalogTestHelpers";
import { createTestDatabase } from "./testDatabase";

/**
 * Sol Ring has three printings: s-cmm (₱150, NM + LP lots), s-c21 (₱90) and s-sld (no stock,
 * newest release). Counterspell has one stocked printing; Plains one unstocked printing.
 */
async function seed() {
  const db = await createTestDatabase();
  const repo = new CatalogRepository(db);
  const sol = { oracleId: "oracle-sol", name: "Sol Ring" };
  await repo.upsertMany([
    card("s-cmm", "Sol Ring", { ...sol, setCode: "cmm", setName: "Commander Masters", releasedAt: "2023-08-04", manaValue: 1 }),
    card("s-c21", "Sol Ring", { ...sol, setCode: "c21", setName: "Commander 2021", releasedAt: "2021-04-23", manaValue: 1 }),
    card("s-sld", "Sol Ring", { ...sol, setCode: "sld", setName: "Secret Lair", releasedAt: "2024-01-01", manaValue: 1 }),
    card("counter", "Counterspell", { manaValue: 2, releasedAt: "2021-06-18" }),
    card("plains", "Plains", { manaValue: 0, releasedAt: "2020-01-01" }),
  ]);
  await addLot(db, "s-cmm", { condition: "NM", price: 150, qty: 2, createdAt: "2026-03-01 00:00:00" });
  await addLot(db, "s-cmm", { condition: "LP", price: 160, qty: 1, createdAt: "2026-03-02 00:00:00" });
  await addLot(db, "s-c21", { price: 90, qty: 3, createdAt: "2026-02-01 00:00:00" });
  const counter = await addLot(db, "counter", { price: 40, qty: 4, createdAt: "2026-01-01 00:00:00" });
  return { repo, counterLotId: counter.id };
}

const q = (input: Record<string, unknown> = {}) => catalogQuerySchema.parse(input);

describe("grouped printings (default)", () => {
  it("defaults to grouped and serves one tile per card across its in-stock printings", async () => {
    const { repo } = await seed();
    expect(q().printings).toBe("grouped");

    const result = await repo.search(q());
    expect(result.total).toBe(2);
    const solTile = result.items.find((item) => item.name === "Sol Ring");
    // Representative = cheapest in-stock printing; figures cover both stocked printings.
    expect(solTile).toMatchObject({
      scryfallId: "s-c21",
      stockQty: 6,
      fromPricePhp: 90,
      printingCount: 2,
      inStockPrintingCount: 2,
      optionCount: 0,
      soleOption: null,
    });
  });

  it("keeps the direct-add lot when the card has a single in-stock printing", async () => {
    const { repo, counterLotId } = await seed();
    const counter = (await repo.search(q())).items.find((item) => item.name === "Counterspell");
    expect(counter).toMatchObject({ printingCount: 1, inStockPrintingCount: 1, optionCount: 1 });
    expect(counter?.soleOption).toMatchObject({ inventoryLotId: counterLotId, pricePhp: 40, qty: 4 });
  });

  it("counts every matching printing when browsing out-of-stock cards too", async () => {
    const { repo } = await seed();
    const result = await repo.search(q({ inStock: "0", sort: "name-asc" }));
    expect(result.total).toBe(3);
    expect(result.items.map((item) => item.name)).toEqual(["Counterspell", "Plains", "Sol Ring"]);
    expect(result.items[2]).toMatchObject({ scryfallId: "s-c21", printingCount: 3, inStockPrintingCount: 2 });
    expect(result.items[1]).toMatchObject({ stockQty: 0, fromPricePhp: null, printingCount: 1 });
  });

  it("applies filters to printings before grouping", async () => {
    const { repo } = await seed();
    const result = await repo.search(q({ inStock: "0", set: "sld" }));
    expect(result.items).toHaveLength(1);
    // Only the Secret Lair printing matches: it becomes the (out-of-stock) representative.
    expect(result.items[0]).toMatchObject({ scryfallId: "s-sld", stockQty: 0, printingCount: 1, inStockPrintingCount: 0 });
  });

  it("sorts grouped cards by their cheapest matching printing", async () => {
    const { repo } = await seed();
    const result = await repo.search(q({ sort: "price-desc" }));
    expect(result.items.map((item) => [item.name, item.fromPricePhp])).toEqual([
      ["Sol Ring", 90],
      ["Counterspell", 40],
    ]);
  });

  it("pages and counts cards, not printings, including past the last page", async () => {
    const { repo } = await seed();
    const second = await repo.search(q({ inStock: "0", sort: "name-asc", pageSize: "2", page: "2" }));
    expect(second.total).toBe(3);
    expect(second.items.map((item) => item.name)).toEqual(["Sol Ring"]);
    const beyond = await repo.search(q({ inStock: "0", pageSize: "2", page: "5" }));
    expect(beyond).toEqual({ items: [], total: 3 });
  });
});

describe('"all" printings mode', () => {
  it("serves one tile per printing, exactly as before grouping", async () => {
    const { repo } = await seed();
    const result = await repo.search(q({ inStock: "0", printings: "all" }));
    expect(result.total).toBe(5);
    expect(result.items.every((item) => item.printingCount === 1)).toBe(true);
    const cmm = result.items.find((item) => item.scryfallId === "s-cmm");
    expect(cmm).toMatchObject({ stockQty: 3, fromPricePhp: 150, optionCount: 2, inStockPrintingCount: 1 });
  });
});
