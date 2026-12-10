import { Readable } from "node:stream";
import { createReadStream, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { importCatalog } from "../catalog/importCatalog";
import { CatalogRepository } from "../catalog/catalogRepository";
import { getCatalogVersion } from "../catalog/catalogVersion";
import type { ScryfallBulkCard } from "../catalog/scryfallBulk";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { createTestDatabase } from "./testDatabase";

const fixturePath = fileURLToPath(
  new URL("./fixtures/scryfall-bulk-sample.json", import.meta.url),
);

function lotInput(scryfallId: string) {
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
    qty: 1,
    buyPricePhpPerCopy: 100,
    purchaseDate: "2026-05-13",
    multiplier: 50,
    notes: null,
  };
}

describe("importCatalog", () => {
  it("streams, filters, upserts in batches, backfills inventory and bumps the version", async () => {
    const db = await createTestDatabase();
    const repository = new CatalogRepository(db);
    await new InventoryRepository(db).create(lotInput("lot-not-in-bulk"));

    const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as ScryfallBulkCard[];
    const template = fixture[0] as ScryfallBulkCard;
    const fetched: string[] = [];
    const fetchCard = async (id: string) => {
      fetched.push(id);
      return { ...template, id };
    };
    const run = () =>
      importCatalog({
        source: createReadStream(fixturePath),
        repository,
        db,
        fetchCard,
        batchSize: 3,
        delayMs: 0,
        log: () => {},
      });

    const first = await run();
    expect(first).toMatchObject({ seen: 8, kept: 3, upserted: 3, backfilled: 1, version: 2 });
    expect(fetched).toEqual(["lot-not-in-bulk"]);
    expect(await getCatalogVersion(db)).toBe(2);
    const count = () =>
      db.query<{ n: string }>("SELECT count(*)::text AS n FROM catalog_cards");
    expect((await count())[0]?.n).toBe("4");

    const second = await run();
    expect(second).toMatchObject({ seen: 8, kept: 3, upserted: 3, backfilled: 0 });
    expect((await count())[0]?.n).toBe("4");
  });

  it.each([
    ["a truncated download", () => {
      const source = new Readable({ read() {} });
      source.push('[{"id":"a"},');
      setImmediate(() => source.destroy(new Error("connection dropped")));
      return source;
    }],
    ["malformed JSON", () => Readable.from(['[{"id": ]'])],
  ])("rejects on %s without bumping the catalog version", async (_name, makeSource) => {
    const db = await createTestDatabase();
    const run = importCatalog({
      source: makeSource(),
      repository: new CatalogRepository(db),
      db,
      fetchCard: async () => {
        throw new Error("unexpected");
      },
      delayMs: 0,
      log: () => {},
    });
    await expect(run).rejects.toThrow();
    expect(await getCatalogVersion(db)).toBe(1);
  });
});
