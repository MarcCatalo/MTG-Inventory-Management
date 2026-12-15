import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { catalogQuerySchema } from "@mtg-inventory/shared";
import { CatalogRepository } from "../catalog/catalogRepository";
import { getCatalogVersion } from "../catalog/catalogVersion";
import {
  listCardsNeedingTiles,
  runTileBatch,
  saveTileImage,
  TILE_WIDTH,
  tileKey,
  toTileWebp,
} from "../catalog/tileImages";
import { addLot, card } from "./catalogTestHelpers";
import { createTestDatabase } from "./testDatabase";

const scan = (id: string, stamp = "1") => `https://cards.scryfall.io/normal/front/${id}.jpg?${stamp}`;

async function seed() {
  const db = await createTestDatabase();
  const repo = new CatalogRepository(db);
  await repo.upsertMany([
    card("old", "Old Card", { imageNormal: scan("old"), releasedAt: "1994-01-01" }),
    card("new", "New Card", { imageNormal: scan("new"), releasedAt: "2026-11-01" }),
    card("stocked", "Stocked Card", { imageNormal: scan("stocked"), releasedAt: "2000-01-01" }),
    card("noimage", "No Image", { imageNormal: null }),
  ]);
  await addLot(db, "stocked", { price: 100 });
  return { db, repo };
}

describe("tileKey", () => {
  it("names the copy after the card and changes when Scryfall's scan URL changes", () => {
    const first = tileKey("abc", scan("abc", "1"));
    expect(first).toMatch(/^tiles\/abc-[0-9a-f]{10}\.webp$/);
    expect(tileKey("abc", scan("abc", "1"))).toBe(first);
    expect(tileKey("abc", scan("abc", "2"))).not.toBe(first);
  });
});

describe("listCardsNeedingTiles", () => {
  it("lists cards with a scan but no current copy: stocked first, then newest released, up to the limit", async () => {
    const { db } = await seed();
    expect(await listCardsNeedingTiles(db, 10)).toEqual([
      { scryfallId: "stocked", imageNormal: scan("stocked") },
      { scryfallId: "new", imageNormal: scan("new") },
      { scryfallId: "old", imageNormal: scan("old") },
    ]);
    expect(await listCardsNeedingTiles(db, 1)).toHaveLength(1);
  });

  it("skips cards whose copy matches the current scan, and lists them again when the scan changes", async () => {
    const { db, repo } = await seed();
    await saveTileImage(db, "new", "https://img.example/tiles/new.webp", scan("new"));
    expect((await listCardsNeedingTiles(db, 10)).map((c) => c.scryfallId)).toEqual(["stocked", "old"]);

    await repo.upsertMany([card("new", "New Card", { imageNormal: scan("new", "2"), releasedAt: "2026-11-01" })]);
    expect((await listCardsNeedingTiles(db, 10)).map((c) => c.scryfallId)).toContain("new");
  });
});

describe("catalog summaries", () => {
  it("expose the copy only while it was made from the current scan", async () => {
    const { db, repo } = await seed();
    await saveTileImage(db, "stocked", "https://img.example/tiles/stocked.webp", scan("stocked"));
    const query = catalogQuerySchema.parse({ q: "Stocked Card" });
    expect((await repo.search(query)).items[0]?.imageTile).toBe("https://img.example/tiles/stocked.webp");
    expect((await repo.getDetail("stocked"))?.card.imageTile).toBe("https://img.example/tiles/stocked.webp");

    await repo.upsertMany([card("stocked", "Stocked Card", { imageNormal: scan("stocked", "2"), releasedAt: "2000-01-01" })]);
    expect((await repo.search(query)).items[0]?.imageTile).toBeNull();
  });
});

describe("toTileWebp", () => {
  it("shrinks a scan to a WebP 336 px wide", async () => {
    const jpeg = await sharp({ create: { width: 488, height: 680, channels: 3, background: "#3366aa" } })
      .jpeg()
      .toBuffer();
    const tile = await toTileWebp(jpeg);
    const meta = await sharp(tile).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(TILE_WIDTH);
    expect(meta.height).toBe(468);
  });
});

describe("runTileBatch", () => {
  it("uploads each copy, records it, keeps going past a failure, and bumps the catalog version", async () => {
    const { db } = await seed();
    const versionBefore = await getCatalogVersion(db);
    const upload = vi.fn(async () => {});
    const result = await runTileBatch({
      db,
      limit: 10,
      concurrency: 2,
      publicBaseUrl: "https://img.example/",
      fetchImage: async (url) => {
        if (url.includes("/old.jpg")) throw new Error("404");
        return Buffer.from(url);
      },
      resize: async (input) => Buffer.concat([input, Buffer.from("-webp")]),
      upload,
      log: () => {},
    });

    expect(result).toEqual({ processed: 3, saved: 2, failed: 1 });
    expect(upload).toHaveBeenCalledWith(tileKey("new", scan("new")), Buffer.from(`${scan("new")}-webp`));
    const rows = await db.query<{ scryfall_id: string; image_tile: string | null }>(
      "SELECT scryfall_id, image_tile FROM catalog_cards WHERE image_tile IS NOT NULL ORDER BY scryfall_id",
    );
    expect(rows).toEqual([
      { scryfall_id: "new", image_tile: `https://img.example/${tileKey("new", scan("new"))}` },
      { scryfall_id: "stocked", image_tile: `https://img.example/${tileKey("stocked", scan("stocked"))}` },
    ]);
    expect(await getCatalogVersion(db)).toBe(versionBefore + 1);
  });

  it("leaves the catalog version alone when there is nothing to do", async () => {
    const { db } = await seed();
    await db.query("UPDATE catalog_cards SET image_tile = 'x', image_tile_source = image_normal");
    const versionBefore = await getCatalogVersion(db);
    const result = await runTileBatch({
      db,
      limit: 10,
      concurrency: 2,
      publicBaseUrl: "https://img.example",
      fetchImage: async () => Buffer.from(""),
      resize: async (input) => input,
      upload: async () => {},
      log: () => {},
    });
    expect(result).toEqual({ processed: 0, saved: 0, failed: 0 });
    expect(await getCatalogVersion(db)).toBe(versionBefore);
  });
});
