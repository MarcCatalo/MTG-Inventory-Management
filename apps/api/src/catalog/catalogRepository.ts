import type { Db } from "../db/connection";
import { NOW_UTC_TEXT } from "../repositories/inventoryRepository";
import type { InventoryLot } from "@mtg-inventory/shared";
import { normalizeName, type CatalogRow } from "./scryfallBulk";

const COLUMNS = [
  "scryfall_id",
  "oracle_id",
  "name",
  "name_search",
  "set_code",
  "set_name",
  "set_type",
  "collector_number",
  "collector_number_sort",
  "lang",
  "rarity",
  "colors",
  "color_identity",
  "mana_value",
  "type_line",
  "primary_types",
  "finishes",
  "legal_formats",
  "image_small",
  "image_normal",
  "image_large",
  "released_at",
  "source",
] as const;

const CASTS: Record<string, string> = {
  colors: "::text[]",
  color_identity: "::text[]",
  primary_types: "::text[]",
  finishes: "::text[]",
  legal_formats: "::text[]",
  released_at: "::date",
};

function toParams(row: CatalogRow): unknown[] {
  return [
    row.scryfallId,
    row.oracleId,
    row.name,
    row.nameSearch,
    row.setCode,
    row.setName,
    row.setType,
    row.collectorNumber,
    row.collectorNumberSort,
    row.lang,
    row.rarity,
    row.colors,
    row.colorIdentity,
    row.manaValue,
    row.typeLine,
    row.primaryTypes,
    row.finishes,
    row.legalFormats,
    row.imageSmall,
    row.imageNormal,
    row.imageLarge,
    row.releasedAt,
    row.source,
  ];
}

function valuesTuple(offset: number): string {
  return `(${COLUMNS.map((col, i) => `$${offset + i + 1}${CASTS[col] ?? ""}`).join(", ")})`;
}

/** Minimal catalog row for a card that was added as a lot before the bulk import knew it. */
export function lotToCatalogRow(lot: InventoryLot): CatalogRow {
  return {
    scryfallId: lot.scryfallId,
    oracleId: lot.oracleId,
    name: lot.cardName,
    nameSearch: normalizeName(lot.cardName),
    setCode: lot.setCode,
    setName: lot.setName,
    setType: null,
    collectorNumber: lot.collectorNumber,
    collectorNumberSort: null,
    lang: "en",
    rarity: lot.rarity,
    colors: [],
    colorIdentity: lot.colorIdentity,
    manaValue: null,
    typeLine: null,
    primaryTypes: [],
    finishes: [],
    legalFormats: [],
    imageSmall: lot.imageUris?.small ?? null,
    imageNormal: lot.imageUris?.normal ?? null,
    imageLarge: lot.imageUris?.large ?? null,
    releasedAt: null,
    source: "inventory",
  };
}

export class CatalogRepository {
  constructor(private readonly db: Db) {}

  /** Upserts rows in one statement. The caller batches (Postgres caps params at 65535). */
  async upsertMany(rows: CatalogRow[]): Promise<number> {
    if (rows.length === 0) return 0;

    const tuples = rows.map((_, i) => valuesTuple(i * COLUMNS.length));
    const updates = COLUMNS.filter((col) => col !== "scryfall_id")
      .map((col) => `${col} = EXCLUDED.${col}`)
      .join(", ");

    await this.db.query(
      `INSERT INTO catalog_cards (${COLUMNS.join(", ")})
       VALUES ${tuples.join(", ")}
       ON CONFLICT (scryfall_id) DO UPDATE SET ${updates}, updated_at = ${NOW_UTC_TEXT}`,
      rows.flatMap(toParams),
    );
    return rows.length;
  }

  async insertIfMissing(row: CatalogRow): Promise<void> {
    await this.db.query(
      `INSERT INTO catalog_cards (${COLUMNS.join(", ")})
       VALUES ${valuesTuple(0)}
       ON CONFLICT (scryfall_id) DO NOTHING`,
      toParams(row),
    );
  }

  async findInventoryIdsNeedingBackfill(): Promise<string[]> {
    const rows = await this.db.query<{ scryfall_id: string }>(
      `SELECT DISTINCT l.scryfall_id
       FROM inventory_lots l
       LEFT JOIN catalog_cards c ON c.scryfall_id = l.scryfall_id
       WHERE l.qty > 0 AND NOT l.is_sold_out
         AND (c.scryfall_id IS NULL OR c.source = 'inventory')
       ORDER BY l.scryfall_id`,
    );
    return rows.map((r) => r.scryfall_id);
  }
}
