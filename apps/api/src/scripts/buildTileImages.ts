import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { runTileBatch, toTileWebp } from "../catalog/tileImages";
import { createDatabase } from "../db/connection";
import { SCRYFALL_HEADERS } from "../providers/scryfallClient";

/**
 * Makes small WebP copies of card scans and uploads them to Cloudflare R2.
 * Env: DATABASE_URL, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
 * R2_PUBLIC_BASE_URL; optional TILE_LIMIT (default 15000) and TILE_CONCURRENCY (default 6).
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

async function main(): Promise<void> {
  const bucket = required("R2_BUCKET");
  const s3 = new S3Client({
    region: "auto",
    endpoint: `https://${required("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
    },
  });
  const db = createDatabase();
  try {
    const result = await runTileBatch({
      db,
      limit: Number(process.env.TILE_LIMIT ?? 15000),
      concurrency: Number(process.env.TILE_CONCURRENCY ?? 6),
      publicBaseUrl: required("R2_PUBLIC_BASE_URL"),
      fetchImage: async (url) => {
        const response = await fetch(url, { headers: { "User-Agent": SCRYFALL_HEADERS["User-Agent"] } });
        if (!response.ok) throw new Error(`image download failed with ${response.status}`);
        return Buffer.from(await response.arrayBuffer());
      },
      resize: toTileWebp,
      upload: async (key, body) => {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: "image/webp",
            // Names change whenever the scan changes, so a copy never needs refreshing.
            CacheControl: "public, max-age=31536000, immutable",
          }),
        );
      },
      log: console.log,
    });
    console.log(`Done: ${result.saved} copies made, ${result.failed} skipped, of ${result.processed} cards`);
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
