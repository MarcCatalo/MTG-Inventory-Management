import { Readable } from "node:stream";
import { CatalogRepository } from "../catalog/catalogRepository";
import { importCatalog } from "../catalog/importCatalog";
import {
  getImportedSetCodes,
  manilaToday,
  newSetCodes,
  releasedSetCodes,
  saveImportedSetCodes,
} from "../catalog/newSets";
import { createDatabase } from "../db/connection";
import { SCRYFALL_HEADERS, ScryfallClient } from "../providers/scryfallClient";

async function main(): Promise<void> {
  const db = createDatabase();
  try {
    const client = new ScryfallClient();
    const releasedSets = releasedSetCodes(await client.getSets(), manilaToday(new Date()));

    // Nightly runs pass --if-new-sets and skip the import unless a new set has released.
    if (process.argv.includes("--if-new-sets")) {
      const fresh = newSetCodes(releasedSets, await getImportedSetCodes(db));
      if (fresh.length === 0) {
        console.log("No new sets since the last import; skipping.");
        return;
      }
      console.log(`New sets: ${fresh.join(", ")}`);
    }

    const uri = await client.getBulkDownloadUri("default_cards");
    console.log(`Downloading ${uri}`);
    const response = await fetch(uri, { headers: SCRYFALL_HEADERS });
    if (!response.ok || !response.body) {
      throw new Error(`Bulk download failed with ${response.status}`);
    }

    const result = await importCatalog({
      source: Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      gzip: uri.endsWith(".gz"),
      repository: new CatalogRepository(db),
      db,
      fetchCard: (id) => client.getBulkCard(id),
      log: console.log,
    });
    await saveImportedSetCodes(db, releasedSets);
    console.log(
      `Done: seen ${result.seen}, kept ${result.kept}, upserted ${result.upserted}, ` +
        `backfilled ${result.backfilled}, catalog version ${result.version}`,
    );
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
