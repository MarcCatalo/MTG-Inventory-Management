import { pipeline } from "node:stream";
import { createGunzip } from "node:zlib";
import type { Db } from "../db/connection";
import type { CatalogRepository } from "./catalogRepository";
import { bumpCatalogVersion } from "./catalogVersion";
import {
  isCatalogPrinting,
  toCatalogRow,
  type CatalogRow,
  type ScryfallBulkCard,
} from "./scryfallBulk";

const DEFAULT_BATCH_SIZE = 1000;
/** Scryfall asks for at most ~10 requests per second. */
const DEFAULT_BACKFILL_DELAY_MS = 110;

export interface ImportCatalogDeps {
  /** Scryfall bulk data as JSON lines: one card object per line. */
  source: NodeJS.ReadableStream;
  /** The source is gzip-compressed (Scryfall serves `.jsonl.gz`). */
  gzip?: boolean;
  repository: CatalogRepository;
  db: Db;
  fetchCard: (id: string) => Promise<ScryfallBulkCard>;
  batchSize?: number;
  /** Pause between backfill requests; tests pass 0. */
  delayMs?: number;
  log?: (line: string) => void;
}

export interface ImportCatalogResult {
  seen: number;
  kept: number;
  upserted: number;
  backfilled: number;
  version: number;
}

const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

/**
 * Yields one parsed card per non-empty line. Iterating the stream with for-await
 * rejects on any upstream error (dropped download, bad gzip), and a malformed or
 * truncated line throws, so a broken file never reaches the version bump.
 */
export async function* readJsonLines(
  stream: AsyncIterable<Buffer | string>,
): AsyncGenerator<ScryfallBulkCard> {
  let buffered = "";
  let lineNumber = 0;
  const parse = (line: string) => {
    lineNumber += 1;
    try {
      return JSON.parse(line) as ScryfallBulkCard;
    } catch {
      throw new Error(`Malformed JSON on line ${lineNumber}`);
    }
  };
  for await (const chunk of stream) {
    buffered += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    let newline = buffered.indexOf("\n");
    while (newline !== -1) {
      const line = buffered.slice(0, newline).trim();
      buffered = buffered.slice(newline + 1);
      if (line) yield parse(line);
      newline = buffered.indexOf("\n");
    }
  }
  const last = buffered.trim();
  if (last) yield parse(last);
}

export async function importCatalog(deps: ImportCatalogDeps): Promise<ImportCatalogResult> {
  const { source, repository, db, fetchCard } = deps;
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  const delayMs = deps.delayMs ?? DEFAULT_BACKFILL_DELAY_MS;
  const log = deps.log ?? (() => {});

  let seen = 0;
  let kept = 0;
  let upserted = 0;
  let backfilled = 0;
  // Keyed by scryfall id so one INSERT never touches the same row twice (last wins).
  let batch = new Map<string, CatalogRow>();

  const flush = async () => {
    if (batch.size === 0) return;
    upserted += await repository.upsertMany([...batch.values()]);
    batch = new Map();
    log(`seen ${seen}, kept ${kept}, upserted ${upserted}`);
  };

  // pipeline forwards a download or gunzip error to the stream we iterate.
  const text = deps.gzip ? pipeline(source, createGunzip(), () => {}) : source;
  for await (const card of readJsonLines(text as AsyncIterable<Buffer | string>)) {
    seen += 1;
    if (!isCatalogPrinting(card)) continue;
    kept += 1;
    batch.set(card.id, toCatalogRow(card));
    if (batch.size >= batchSize) await flush();
  }
  await flush();

  const ids = await repository.findInventoryIdsNeedingBackfill();
  for (const [index, id] of ids.entries()) {
    if (index > 0) await sleep(delayMs);
    try {
      await repository.upsertMany([toCatalogRow(await fetchCard(id))]);
      backfilled += 1;
    } catch (error) {
      log(`backfill skipped ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const version = await bumpCatalogVersion(db);
  return { seen, kept, upserted, backfilled, version };
}
