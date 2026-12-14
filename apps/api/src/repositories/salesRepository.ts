import { firstRow, type Db } from "../db/connection";
import { conflict } from "../http/httpError";
import { NOW_UTC_TEXT } from "./inventoryRepository";

export interface CreateSaleRecordInput {
  sellDate: string;
  buyerOrChannel: string | null;
  notes: string | null;
  actualTotalPhp: number;
  suggestedTotalPhp: number;
  realizedPnlPhp: number;
  items: Array<{
    inventoryLotId: number;
    cardName: string;
    setCode: string;
    condition: string;
    foilType: string;
    qtySold: number;
    buyPricePhpPerCopy: number;
    marketPriceUsdAtSale: number | null;
    multiplierUsed: number;
    suggestedPricePhpPerCopy: number | null;
    actualSellPricePhpPerCopy: number;
    realizedPnlPhp: number;
    notes: string | null;
  }>;
}

interface SaleRow {
  id: number;
  sell_date: string;
  buyer_or_channel: string | null;
  notes: string | null;
  actual_total_php: number;
  suggested_total_php: number;
  realized_pnl_php: number;
  created_at: string;
}

interface SaleItemRow {
  id: number;
  sale_id: number;
  inventory_lot_id: number;
  card_name: string;
  set_code: string;
  condition: string;
  foil_type: string;
  qty_sold: number;
  buy_price_php_per_copy: number;
  market_price_usd_at_sale: number | null;
  multiplier_used: number;
  suggested_price_php_per_copy: number | null;
  actual_sell_price_php_per_copy: number;
  realized_pnl_php: number;
  notes: string | null;
}

export class SalesRepository {
  constructor(private readonly db: Db) {}

  async list() {
    const sales = await this.db.query<SaleRow>(
      "SELECT * FROM sales ORDER BY sell_date DESC, created_at DESC, id DESC",
    );
    const items = await this.db.query<SaleItemRow>(
      "SELECT * FROM sale_items ORDER BY id ASC",
    );

    return sales.map((sale) => ({
      id: sale.id,
      sellDate: sale.sell_date,
      buyerOrChannel: sale.buyer_or_channel,
      notes: sale.notes,
      actualTotalPhp: sale.actual_total_php,
      suggestedTotalPhp: sale.suggested_total_php,
      realizedPnlPhp: sale.realized_pnl_php,
      createdAt: sale.created_at,
      items: items
        .filter((item) => item.sale_id === sale.id)
        .map((item) => ({
          id: item.id,
          inventoryLotId: item.inventory_lot_id,
          cardName: item.card_name,
          setCode: item.set_code,
          condition: item.condition,
          foilType: item.foil_type,
          qtySold: item.qty_sold,
          buyPricePhpPerCopy: item.buy_price_php_per_copy,
          marketPriceUsdAtSale: item.market_price_usd_at_sale,
          multiplierUsed: item.multiplier_used,
          suggestedPricePhpPerCopy: item.suggested_price_php_per_copy,
          actualSellPricePhpPerCopy: item.actual_sell_price_php_per_copy,
          realizedPnlPhp: item.realized_pnl_php,
          notes: item.notes,
        })),
    }));
  }

  /**
   * Records the sale and its line items and decrements lot stock,
   * all in one transaction.
   */
  async create(input: CreateSaleRecordInput) {
    return this.db.transaction(async (tx) => {
      const saleRows = await tx.query<{ id: number }>(
        `
          INSERT INTO sales (
            sell_date, buyer_or_channel, notes, actual_total_php,
            suggested_total_php, realized_pnl_php
          ) VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id
        `,
        [
          input.sellDate,
          input.buyerOrChannel,
          input.notes,
          input.actualTotalPhp,
          input.suggestedTotalPhp,
          input.realizedPnlPhp,
        ],
      );
      const sale = firstRow(saleRows, "Inserted sale");

      for (const item of input.items) {
        await tx.query(
          `
            INSERT INTO sale_items (
              sale_id, inventory_lot_id, card_name, set_code, condition, foil_type,
              qty_sold, buy_price_php_per_copy, market_price_usd_at_sale,
              multiplier_used, suggested_price_php_per_copy,
              actual_sell_price_php_per_copy, realized_pnl_php, notes
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          `,
          [
            sale.id,
            item.inventoryLotId,
            item.cardName,
            item.setCode,
            item.condition,
            item.foilType,
            item.qtySold,
            item.buyPricePhpPerCopy,
            item.marketPriceUsdAtSale,
            item.multiplierUsed,
            item.suggestedPricePhpPerCopy,
            item.actualSellPricePhpPerCopy,
            item.realizedPnlPhp,
            item.notes,
          ],
        );

        const updated = await tx.query(
          `
            UPDATE inventory_lots
            SET
              qty = qty - $2,
              is_sold_out = (qty - $2) <= 0,
              updated_at = ${NOW_UTC_TEXT}
            WHERE id = $1 AND qty >= $2
            RETURNING id
          `,
          [item.inventoryLotId, item.qtySold],
        );

        if (updated.length === 0) {
          throw conflict(
            `Cannot sell ${item.qtySold} of lot ${item.inventoryLotId}; not enough stock`,
          );
        }
      }

      return { id: sale.id, ...input };
    });
  }
}
