import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Db } from "../db/connection";
import { bumpCatalogVersion } from "./catalogVersion";

/** Twice the catalog tile's ~170 px width, so tiles stay sharp on high-density screens. */
export const TILE_WIDTH = 336;
const TILE_QUALITY = 72;

export interface CardNeedingTile {
  scryfallId: string;
  imageNormal: string;
}

/**
 * Object name for a card's copy. It includes a hash of the scan URL (Scryfall adds a timestamp
 * when it replaces a scan), so a new scan gets a new name and cached copies never go stale.
 */
export function tileKey(scryfallId: string, sourceUrl: string): string {
  const hash = createHash("sha1").update(sourceUrl).digest("hex").slice(0, 10);
  return `tiles/${scryfallId}-${hash}.webp`;
}

/** Cards with a scan but no copy made from that scan: stocked cards first, then newest releases. */
export async function listCardsNeedingTiles(db: Db, limit: number): Promise<CardNeedingTile[]> {
  const rows = await db.query<{ scryfall_id: string; image_normal: string }>(
    `SELECT c.scryfall_id, c.image_normal
     FROM catalog_cards c
     WHERE c.image_normal IS NOT NULL
       AND c.image_tile_source IS DISTINCT FROM c.image_normal
     ORDER BY EXISTS (
         SELECT 1 FROM inventory_lots l
         WHERE l.scryfall_id = c.scryfall_id AND l.qty > 0 AND NOT l.is_sold_out
       ) DESC,
       c.released_at DESC NULLS LAST,
       c.scryfall_id
     LIMIT $1`,
    [limit],
  );
  return rows.map((row) => ({ scryfallId: row.scryfall_id, imageNormal: row.image_normal }));
}

export async function saveTileImage(db: Db, scryfallId: string, tileUrl: string, sourceUrl: string): Promise<void> {
  await db.query("UPDATE catalog_cards SET image_tile = $2, image_tile_source = $3 WHERE scryfall_id = $1", [
    scryfallId,
    tileUrl,
    sourceUrl,
  ]);
}

/** Resizes a scan to a TILE_WIDTH-wide WebP. */
export async function toTileWebp(input: Buffer): Promise<Buffer> {
  return sharp(input).resize({ width: TILE_WIDTH }).webp({ quality: TILE_QUALITY }).toBuffer();
}

export interface TileBatchDeps {
  db: Db;
  /** Most cards to process this run (the first backfill is spread over several nights). */
  limit: number;
  /** Downloads at once; kept low to be polite to Scryfall's image server. */
  concurrency: number;
  /** Public address of the bucket, e.g. https://images.example.com */
  publicBaseUrl: string;
  fetchImage: (url: string) => Promise<Buffer>;
  resize: (input: Buffer) => Promise<Buffer>;
  upload: (key: string, body: Buffer) => Promise<void>;
  log: (message: string) => void;
}

export interface TileBatchResult {
  processed: number;
  saved: number;
  failed: number;
}

export async function runTileBatch(deps: TileBatchDeps): Promise<TileBatchResult> {
  const cards = await listCardsNeedingTiles(deps.db, deps.limit);
  const base = deps.publicBaseUrl.replace(/\/+$/, "");
  let next = 0;
  let saved = 0;
  let failed = 0;

  async function worker(): Promise<void> {
    while (next < cards.length) {
      const card = cards[next++]!;
      try {
        const key = tileKey(card.scryfallId, card.imageNormal);
        await deps.upload(key, await deps.resize(await deps.fetchImage(card.imageNormal)));
        await saveTileImage(deps.db, card.scryfallId, `${base}/${key}`, card.imageNormal);
        saved++;
      } catch (error) {
        failed++;
        deps.log(`Skipped ${card.scryfallId}: ${error instanceof Error ? error.message : String(error)}`);
      }
      if ((saved + failed) % 1000 === 0) deps.log(`${saved + failed} of ${cards.length} done`);
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, deps.concurrency) }, worker));
  // Catalog responses are cached per version: bump it so the storefront picks up the copies.
  if (saved > 0) await bumpCatalogVersion(deps.db);
  return { processed: cards.length, saved, failed };
}
