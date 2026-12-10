import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createTestDatabase, createTestDatabaseWithRaw } from "./testDatabase";

describe("catalog schema", () => {
  it("creates catalog_cards and finds names by trigram substring", async () => {
    const db = await createTestDatabase();
    await db.query(
      `INSERT INTO catalog_cards
        (scryfall_id, oracle_id, name, name_search, set_code, set_name, set_type,
         collector_number, collector_number_sort, lang, rarity)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      ["sf-1", "or-1", "Sol Ring", "sol ring", "c21", "Commander 2021", "commander", "263", 263, "en", "uncommon"],
    );
    const rows = await db.query<{ scryfall_id: string }>(
      "SELECT scryfall_id FROM catalog_cards WHERE name_search ILIKE '%ol ri%'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.scryfall_id).toBe("sf-1");
  });

  it("seeds catalog_version = 1", async () => {
    const db = await createTestDatabase();
    const rows = await db.query<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'catalog_version'",
    );
    expect(rows).toEqual([{ value: "1" }]);
  });

  it("re-running schema.sql is idempotent", async () => {
    const { pglite } = await createTestDatabaseWithRaw();
    const schemaSql = readFileSync(
      fileURLToPath(new URL("../db/schema.sql", import.meta.url)),
      "utf8",
    );
    await expect(pglite.exec(schemaSql)).resolves.toBeDefined();
  });
});
