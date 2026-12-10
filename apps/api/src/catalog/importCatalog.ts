import { pipeline } from "node:stream";
import streamJson from "stream-json";
import streamArray from "stream-json/streamers/StreamArray.js";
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
  source: NodeJS.ReadableStream;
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

  // pipeline forwards an error from any stage (download, parser, array) to the iterator.
  const cards = pipeline(
    source as NodeJS.ReadableStream,
    streamJson.parser(),
    streamArray.streamArray(),
    () => {},
  );
  for await (const { value } of cards as AsyncIterable<{ value: ScryfallBulkCard }>) {
    seen += 1;
    if (!isCatalogPrinting(value)) continue;
    kept += 1;
    batch.set(value.id, toCatalogRow(value));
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
