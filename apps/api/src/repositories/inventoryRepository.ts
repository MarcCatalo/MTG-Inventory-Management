import {
  calculateSuggestedPricePhp,
  type CreateInventoryLotInput,
  type InventoryLot,
} from "@mtg-inventory/shared";
import { firstRow, type Db } from "../db/connection";

interface InventoryLotRow {
  id: number;
  scryfall_id: string;
  oracle_id: string | null;
  tcgplayer_id: number | null;
  card_name: string;
  set_code: string;
  set_name: string;
  collector_number: string;
  rarity: string;
  color_identity: string;
  image_uris: string | null;
  condition: InventoryLot["condition"];
  foil_type: InventoryLot["foilType"];
  language: InventoryLot["language"];
  qty: number;
  buy_price_php_per_copy: number;
  purchase_date: string;
  multiplier: number;
  market_price_usd: number | null;
  suggested_price_php: number | null;
  price_last_updated: string | null;
  notes: string | null;
  is_sold_out: boolean;
  created_at: string;
  updated_at: string;
}

export interface ListLotsOptions {
  includeSoldOut?: boolean;
}

export const NOW_UTC_TEXT =
  "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

export class InventoryRepository {
  constructor(private readonly db: Db) {}

  async create(input: CreateInventoryLotInput): Promise<InventoryLot> {
    const rows = await this.db.query<InventoryLotRow>(
      `
        INSERT INTO inventory_lots (
          scryfall_id, oracle_id, tcgplayer_id, card_name, set_code, set_name,
          collector_number, rarity, color_identity, image_uris, condition,
          foil_type, language, qty, buy_price_php_per_copy, purchase_date,
          multiplier, notes
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18
        )
        RETURNING *
      `,
      [
        input.scryfallId,
        input.oracleId ?? null,
        input.tcgplayerId ?? null,
        input.cardName,
        input.setCode,
        input.setName,
        input.collectorNumber,
        input.rarity,
        JSON.stringify(input.colorIdentity),
        input.imageUris ? JSON.stringify(input.imageUris) : null,
        input.condition,
        input.foilType,
        input.language,
        input.qty,
        input.buyPricePhpPerCopy,
        input.purchaseDate,
        input.multiplier,
        input.notes ?? null,
      ],
    );

    return mapInventoryLotRow(firstRow(rows, "Inserted inventory lot"));
  }

  async list(options: ListLotsOptions = {}): Promise<InventoryLot[]> {
    const rows = await this.db.query<InventoryLotRow>(
      `
        SELECT * FROM inventory_lots
        WHERE ($1::boolean OR is_sold_out = FALSE)
        ORDER BY created_at DESC, id DESC
      `,
      [options.includeSoldOut ?? false],
    );

    return rows.map(mapInventoryLotRow);
  }

  async getById(id: number): Promise<InventoryLot> {
    const [row] = await this.db.query<InventoryLotRow>(
      "SELECT * FROM inventory_lots WHERE id = $1",
      [id],
    );

    if (!row) {
      throw new Error(`Inventory lot ${id} was not found`);
    }

    return mapInventoryLotRow(row);
  }

  async update(
    id: number,
    input: Partial<
      Pick<
        InventoryLot,
        | "condition"
        | "foilType"
        | "language"
        | "qty"
        | "buyPricePhpPerCopy"
        | "purchaseDate"
        | "multiplier"
        | "notes"
      >
    >,
  ): Promise<InventoryLot> {
    const current = await this.getById(id);
    const next = { ...current, ...input };
    // The selling price is derived from market price x multiplier, so it must
    // follow the multiplier whenever the lot is edited.
    const suggestedPricePhp =
      next.marketPriceUsd === null
        ? null
        : calculateSuggestedPricePhp(next.marketPriceUsd, next.multiplier).rounded;

    const rows = await this.db.query<InventoryLotRow>(
      `
        UPDATE inventory_lots
        SET
          condition = $2,
          foil_type = $3,
          language = $4,
          qty = $5,
          buy_price_php_per_copy = $6,
          purchase_date = $7,
          multiplier = $8,
          notes = $9,
          is_sold_out = $10,
          suggested_price_php = $11,
          updated_at = ${NOW_UTC_TEXT}
        WHERE id = $1
        RETURNING *
      `,
      [
        id,
        next.condition,
        next.foilType,
        next.language,
        next.qty,
        next.buyPricePhpPerCopy,
        next.purchaseDate,
        next.multiplier,
        next.notes ?? null,
        next.qty <= 0,
        suggestedPricePhp,
      ],
    );

    return mapInventoryLotRow(firstRow(rows, `Inventory lot ${id}`));
  }

  /**
   * Sets one multiplier on every lot and recalculates each selling price from
   * its stored market price. Returns how many lots were updated.
   */
  async applyMultiplierToAll(multiplier: number): Promise<number> {
    // Mirrors calculateSuggestedPricePhp: raw = round(usd x multiplier, 2),
    // then rounded to the nearest 10 PHP.
    const rows = await this.db.query<{ id: number }>(
      `
        UPDATE inventory_lots
        SET
          multiplier = $1,
          suggested_price_php = CASE
            WHEN market_price_usd IS NULL THEN NULL
            ELSE (round(round((market_price_usd * $1)::numeric, 2) / 10) * 10)::double precision
          END,
          updated_at = ${NOW_UTC_TEXT}
        RETURNING id
      `,
      [multiplier],
    );
    return rows.length;
  }

  async delete(id: number): Promise<void> {
    await this.db.query("DELETE FROM inventory_lots WHERE id = $1", [id]);
  }

  async updatePricing(input: {
    id: number;
    marketPriceUsd: number | null;
    suggestedPricePhp: number | null;
    priceLastUpdated: string;
  }): Promise<InventoryLot> {
    const [row] = await this.db.query<InventoryLotRow>(
      `
        UPDATE inventory_lots
        SET
          market_price_usd = $2,
          suggested_price_php = $3,
          price_last_updated = $4,
          updated_at = ${NOW_UTC_TEXT}
        WHERE id = $1
        RETURNING *
      `,
      [input.id, input.marketPriceUsd, input.suggestedPricePhp, input.priceLastUpdated],
    );

    if (!row) {
      throw new Error(`Inventory lot ${input.id} was not found`);
    }

    return mapInventoryLotRow(row);
  }
}

function mapInventoryLotRow(row: InventoryLotRow): InventoryLot {
  return {
    id: row.id,
    scryfallId: row.scryfall_id,
    oracleId: row.oracle_id,
    tcgplayerId: row.tcgplayer_id,
    cardName: row.card_name,
    setCode: row.set_code,
    setName: row.set_name,
    collectorNumber: row.collector_number,
    rarity: row.rarity,
    colorIdentity: JSON.parse(row.color_identity) as string[],
    imageUris: row.image_uris
      ? (JSON.parse(row.image_uris) as Record<string, string>)
      : null,
    condition: row.condition,
    foilType: row.foil_type,
    language: row.language,
    qty: row.qty,
    buyPricePhpPerCopy: row.buy_price_php_per_copy,
    purchaseDate: row.purchase_date,
    multiplier: row.multiplier,
    marketPriceUsd: row.market_price_usd,
    suggestedPricePhp: row.suggested_price_php,
    priceLastUpdated: row.price_last_updated,
    notes: row.notes,
    isSoldOut: row.is_sold_out,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
