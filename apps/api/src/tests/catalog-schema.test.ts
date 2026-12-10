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

  it("accepts a NULL collector_number_sort", async () => {
    const db = await createTestDatabase();
    await db.query(
      `INSERT INTO catalog_cards
        (scryfall_id, name, name_search, set_code, set_name, set_type,
         collector_number, collector_number_sort, rarity)
       VALUES ('sf-a', 'Card A', 'card a', 'tst', 'Test Set', 'expansion', 'A', NULL, 'rare')`,
    );
    const rows = await db.query<{ collector_number_sort: number | null }>(
      "SELECT collector_number_sort FROM catalog_cards WHERE scryfall_id = 'sf-a'",
    );
    expect(rows[0]?.collector_number_sort).toBeNull();
  });

  it("accepts a partial inventory-source row without set_type", async () => {
    const db = await createTestDatabase();
    await db.query(
      `INSERT INTO catalog_cards
        (scryfall_id, name, name_search, set_code, set_name, collector_number,
         rarity, color_identity, image_normal, source)
       VALUES ('sf-inv', 'Lot Card', 'lot card', 'tst', 'Test Set', '7',
         'common', '{R}', 'https://img/n.jpg', 'inventory')`,
    );
    const rows = await db.query<{ set_type: string | null; source: string }>(
      "SELECT set_type, source FROM catalog_cards WHERE scryfall_id = 'sf-inv'",
    );
    expect(rows[0]).toEqual({ set_type: null, source: "inventory" });
  });
});
