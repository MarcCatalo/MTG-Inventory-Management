import type { PriceProvider } from "@mtg-inventory/shared";
import { firstRow, type Db } from "../db/connection";
import { NOW_UTC_TEXT } from "./inventoryRepository";

export interface PriceHistoryEntry {
  id: number;
  inventoryLotId: number;
  provider: PriceProvider;
  providerLabel: string;
  priceMetric: string;
  marketPriceUsd: number | null;
  multiplierUsed: number;
  suggestedPricePhpRaw: number | null;
  suggestedPricePhpRounded: number | null;
  foilType: string;
  fetchedAt: string;
  status: "success" | "missing_price" | "failed";
  errorMessage: string | null;
}

interface PriceHistoryRow {
  id: number;
  inventory_lot_id: number;
  provider: PriceProvider;
  provider_label: string;
  price_metric: string;
  market_price_usd: number | null;
  multiplier_used: number;
  suggested_price_php_raw: number | null;
  suggested_price_php_rounded: number | null;
  foil_type: string;
  fetched_at: string;
  status: "success" | "missing_price" | "failed";
  error_message: string | null;
}

export class PriceHistoryRepository {
  constructor(private readonly db: Db) {}

  async create(
    input: Omit<PriceHistoryEntry, "id" | "fetchedAt"> & { fetchedAt?: string },
  ): Promise<PriceHistoryEntry> {
    const rows = await this.db.query<PriceHistoryRow>(
      `
        INSERT INTO price_history (
          inventory_lot_id, provider, provider_label, price_metric,
          market_price_usd, multiplier_used, suggested_price_php_raw,
          suggested_price_php_rounded, foil_type, fetched_at, status, error_message
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, ${NOW_UTC_TEXT}), $11, $12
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
      ],
    );

    return mapPriceHistoryRow(firstRow(rows, "Inserted price history entry"));
  }

  async listForLot(inventoryLotId: number): Promise<PriceHistoryEntry[]> {
    const rows = await this.db.query<PriceHistoryRow>(
      "SELECT * FROM price_history WHERE inventory_lot_id = $1 ORDER BY fetched_at DESC, id DESC",
      [inventoryLotId],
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
    marketPriceUsd: row.market_price_usd,
    multiplierUsed: row.multiplier_used,
    suggestedPricePhpRaw: row.suggested_price_php_raw,
    suggestedPricePhpRounded: row.suggested_price_php_rounded,
    foilType: row.foil_type,
    fetchedAt: row.fetched_at,
    status: row.status,
    errorMessage: row.error_message,
  };
}
