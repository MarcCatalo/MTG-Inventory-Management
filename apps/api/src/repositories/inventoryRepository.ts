import { notFound } from "../http/httpError";
import type {
  CreateInventoryLotInput,
  InventoryLot,
  TcgplayerMatch,
} from "@mtg-inventory/shared";
import { firstRow, type Db } from "../db/connection";

interface InventoryLotRow {
  id: number;
  scryfall_id: string;
  oracle_id: string | null;
  tcgplayer_id: number | null;
  tcgplayer_etched_id: number | null;
  tcgplayer_product_id: number | null;
  tcgplayer_group_id: number | null;
  tcgplayer_url: string | null;
  tcgplayer_match: TcgplayerMatch;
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
  listed_median_usd: number | null;
  market_price_usd: number | null;
  low_price_usd: number | null;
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

/** Fields the admin can edit directly on a lot. */
export type EditableLotFields = Partial<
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
>;

export interface TcgplayerMatchUpdate {
  tcgplayerId?: number | null;
  tcgplayerEtchedId?: number | null;
  tcgplayerProductId: number | null;
  tcgplayerGroupId: number | null;
  tcgplayerUrl: string | null;
  tcgplayerMatch: TcgplayerMatch;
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
          multiplier, notes, tcgplayer_etched_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19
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
        input.tcgplayerEtchedId ?? null,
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
      throw notFound(`Inventory lot ${id} was not found`);
    }

    return mapInventoryLotRow(row);
  }

  async getByIds(ids: number[]): Promise<InventoryLot[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.db.query<InventoryLotRow>(
      "SELECT * FROM inventory_lots WHERE id = ANY($1::int[]) ORDER BY created_at DESC, id DESC",
      [ids],
    );
    return rows.map(mapInventoryLotRow);
  }

  async update(id: number, input: EditableLotFields): Promise<InventoryLot> {
    const current = await this.getById(id);
    const next = { ...current, ...input };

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
      ],
    );

    return mapInventoryLotRow(firstRow(rows, `Inventory lot ${id}`));
  }

  /** Sets one multiplier on every lot; prices are recalculated by the caller. */
  async setMultiplierForAll(multiplier: number): Promise<InventoryLot[]> {
    const rows = await this.db.query<InventoryLotRow>(
      `
        UPDATE inventory_lots
        SET multiplier = $1, updated_at = ${NOW_UTC_TEXT}
        RETURNING *
      `,
      [multiplier],
    );
    return rows.map(mapInventoryLotRow);
  }

  /** Writes recalculated selling prices for many lots in one statement. */
  async setSuggestedPrices(
    entries: Array<{ id: number; suggestedPricePhp: number | null }>,
  ): Promise<void> {
    if (entries.length === 0) {
      return;
    }
    await this.db.query(
      `
        UPDATE inventory_lots AS lot
        SET suggested_price_php = v.price
        FROM unnest($1::int[], $2::double precision[]) AS v(id, price)
        WHERE lot.id = v.id
      `,
      [entries.map((entry) => entry.id), entries.map((entry) => entry.suggestedPricePhp)],
    );
  }

  async updateTcgplayerMatch(
    id: number,
    input: TcgplayerMatchUpdate,
  ): Promise<InventoryLot> {
    const current = await this.getById(id);
    const rows = await this.db.query<InventoryLotRow>(
      `
        UPDATE inventory_lots
        SET
          tcgplayer_id = $2,
          tcgplayer_etched_id = $3,
          tcgplayer_product_id = $4,
          tcgplayer_group_id = $5,
          tcgplayer_url = $6,
          tcgplayer_match = $7,
          updated_at = ${NOW_UTC_TEXT}
        WHERE id = $1
        RETURNING *
      `,
      [
        id,
        input.tcgplayerId === undefined ? current.tcgplayerId : input.tcgplayerId,
        input.tcgplayerEtchedId === undefined
          ? current.tcgplayerEtchedId
          : input.tcgplayerEtchedId,
        input.tcgplayerProductId,
        input.tcgplayerGroupId,
        input.tcgplayerUrl,
        input.tcgplayerMatch,
      ],
    );
    return mapInventoryLotRow(firstRow(rows, `Inventory lot ${id}`));
  }

  async delete(id: number): Promise<void> {
    await this.db.query("DELETE FROM inventory_lots WHERE id = $1", [id]);
  }

  async updatePricing(input: {
    id: number;
    listedMedianUsd: number | null;
    marketPriceUsd: number | null;
    lowPriceUsd: number | null;
    suggestedPricePhp: number | null;
    priceLastUpdated: string;
  }): Promise<InventoryLot> {
    const [row] = await this.db.query<InventoryLotRow>(
      `
        UPDATE inventory_lots
        SET
          listed_median_usd = $2,
          market_price_usd = $3,
          low_price_usd = $4,
          suggested_price_php = $5,
          price_last_updated = $6,
          updated_at = ${NOW_UTC_TEXT}
        WHERE id = $1
        RETURNING *
      `,
      [
        input.id,
        input.listedMedianUsd,
        input.marketPriceUsd,
        input.lowPriceUsd,
        input.suggestedPricePhp,
        input.priceLastUpdated,
      ],
    );

    if (!row) {
      throw notFound(`Inventory lot ${input.id} was not found`);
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
    tcgplayerEtchedId: row.tcgplayer_etched_id,
    tcgplayerProductId: row.tcgplayer_product_id,
    tcgplayerGroupId: row.tcgplayer_group_id,
    tcgplayerUrl: row.tcgplayer_url,
    tcgplayerMatch: row.tcgplayer_match,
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
    listedMedianUsd: row.listed_median_usd,
    marketPriceUsd: row.market_price_usd,
    lowPriceUsd: row.low_price_usd,
    suggestedPricePhp: row.suggested_price_php,
    priceLastUpdated: row.price_last_updated,
    notes: row.notes,
    isSoldOut: row.is_sold_out,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
