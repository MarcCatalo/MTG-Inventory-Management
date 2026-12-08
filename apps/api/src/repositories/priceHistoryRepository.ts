import type { PriceBasis, PriceProvider } from "@mtg-inventory/shared";
import { firstRow, type Db } from "../db/connection";
import { NOW_UTC_TEXT } from "./inventoryRepository";

export type PriceHistoryStatus = "success" | "missing_price" | "failed";

export interface PriceHistoryEntry {
  id: number;
  inventoryLotId: number;
  provider: PriceProvider;
  providerLabel: string;
  priceMetric: string;
  listedMedianUsd: number | null;
  marketPriceUsd: number | null;
  lowPriceUsd: number | null;
  multiplierUsed: number;
  conditionPctUsed: number | null;
  priceBasis: PriceBasis | null;
  suggestedPricePhpRaw: number | null;
  suggestedPricePhpRounded: number | null;
  foilType: string;
  tcgplayerProductId: number | null;
  sourceUpdatedAt: string | null;
  fetchedAt: string;
  status: PriceHistoryStatus;
  errorMessage: string | null;
}

export type CreatePriceHistoryInput = Omit<
  PriceHistoryEntry,
  | "id"
  | "fetchedAt"
  | "listedMedianUsd"
  | "lowPriceUsd"
  | "conditionPctUsed"
  | "priceBasis"
  | "tcgplayerProductId"
  | "sourceUpdatedAt"
> &
  Partial<
    Pick<
      PriceHistoryEntry,
      | "fetchedAt"
      | "listedMedianUsd"
      | "lowPriceUsd"
      | "conditionPctUsed"
      | "priceBasis"
      | "tcgplayerProductId"
      | "sourceUpdatedAt"
    >
  >;

interface PriceHistoryRow {
  id: number;
  inventory_lot_id: number;
  provider: PriceProvider;
  provider_label: string;
  price_metric: string;
  listed_median_usd: number | null;
  market_price_usd: number | null;
  low_price_usd: number | null;
  multiplier_used: number;
  condition_pct_used: number | null;
  price_basis: PriceBasis | null;
  suggested_price_php_raw: number | null;
  suggested_price_php_rounded: number | null;
  foil_type: string;
  tcgplayer_product_id: number | null;
  source_updated_at: string | null;
  fetched_at: string;
  status: PriceHistoryStatus;
  error_message: string | null;
}

export class PriceHistoryRepository {
  constructor(private readonly db: Db) {}

  async create(input: CreatePriceHistoryInput): Promise<PriceHistoryEntry> {
    const rows = await this.db.query<PriceHistoryRow>(
      `
        INSERT INTO price_history (
          inventory_lot_id, provider, provider_label, price_metric,
          market_price_usd, multiplier_used, suggested_price_php_raw,
          suggested_price_php_rounded, foil_type, fetched_at, status, error_message,
          listed_median_usd, low_price_usd, condition_pct_used, price_basis,
          tcgplayer_product_id, source_updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, ${NOW_UTC_TEXT}), $11, $12,
          $13, $14, $15, $16, $17, $18
        )
        RETURNING *
      `,
      [
        input.inventoryLotId,
        input.provider,
        input.providerLabel,
        input.priceMetric,
        input.marketPriceUsd,
        input.multiplierUsed,
        input.suggestedPricePhpRaw,
        input.suggestedPricePhpRounded,
        input.foilType,
        input.fetchedAt ?? null,
        input.status,
        input.errorMessage ?? null,
        input.listedMedianUsd ?? null,
        input.lowPriceUsd ?? null,
        input.conditionPctUsed ?? null,
        input.priceBasis ?? null,
        input.tcgplayerProductId ?? null,
        input.sourceUpdatedAt ?? null,
      ],
    );

    return mapPriceHistoryRow(firstRow(rows, "Inserted price history entry"));
  }

  /** True when this lot already has a successful entry for that TCGCSV update. */
  async hasSuccessForSource(
    inventoryLotId: number,
    sourceUpdatedAt: string,
  ): Promise<boolean> {
    const rows = await this.db.query<{ found: number }>(
      `
        SELECT 1 AS found FROM price_history
        WHERE inventory_lot_id = $1 AND source_updated_at = $2 AND status = 'success'
        LIMIT 1
      `,
      [inventoryLotId, sourceUpdatedAt],
    );
    return rows.length > 0;
  }

  async listForLot(inventoryLotId: number, limit = 200): Promise<PriceHistoryEntry[]> {
    const rows = await this.db.query<PriceHistoryRow>(
      `
        SELECT * FROM price_history WHERE inventory_lot_id = $1
        ORDER BY fetched_at DESC, id DESC
        LIMIT $2
      `,
      [inventoryLotId, limit],
    );

    return rows.map(mapPriceHistoryRow);
  }
}

function mapPriceHistoryRow(row: PriceHistoryRow): PriceHistoryEntry {
  return {
    id: row.id,
    inventoryLotId: row.inventory_lot_id,
    provider: row.provider,
    providerLabel: row.provider_label,
    priceMetric: row.price_metric,
    listedMedianUsd: row.listed_median_usd,
    marketPriceUsd: row.market_price_usd,
    lowPriceUsd: row.low_price_usd,
    multiplierUsed: row.multiplier_used,
    conditionPctUsed: row.condition_pct_used,
    priceBasis: row.price_basis,
    suggestedPricePhpRaw: row.suggested_price_php_raw,
    suggestedPricePhpRounded: row.suggested_price_php_rounded,
    foilType: row.foil_type,
    tcgplayerProductId: row.tcgplayer_product_id,
    sourceUpdatedAt: row.source_updated_at,
    fetchedAt: row.fetched_at,
    status: row.status,
    errorMessage: row.error_message,
  };
}
