import { describe, expect, it } from "vitest";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { SalesRepository } from "../repositories/salesRepository";
import { SalesService } from "../services/salesService";
import { createTestDatabase } from "./testDatabase";

async function setup() {
  const db = await createTestDatabase();
  const inventoryRepository = new InventoryRepository(db);
  const salesService = new SalesService(inventoryRepository, new SalesRepository(db));
  const lot = await inventoryRepository.create({
    scryfallId: "scryfall-test",
    oracleId: null,
    tcgplayerId: null,
    cardName: "Counterspell",
    setCode: "mh2",
    setName: "Modern Horizons 2",
    collectorNumber: "267",
    rarity: "uncommon",
    colorIdentity: ["U"],
    imageUris: null,
    condition: "NM",
    foilType: "nonfoil",
    language: "en",
    qty: 3,
    buyPricePhpPerCopy: 100,
    purchaseDate: "2026-05-13",
    multiplier: 50,
    notes: null,
  });

  return { inventoryRepository, salesService, lot };
}

describe("sales", () => {
  it("records a sale and decrements lot stock", async () => {
    const { inventoryRepository, salesService, lot } = await setup();

    await salesService.createSale({
      sellDate: "2026-06-01",
      items: [{ inventoryLotId: lot.id, qtySold: 3, actualSellPricePhpPerCopy: 150 }],
    });

    const after = await inventoryRepository.getById(lot.id);
    expect(after.qty).toBe(0);
    expect(after.isSoldOut).toBe(true);

    const sales = await salesService.listSales();
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ actualTotalPhp: 450, realizedPnlPhp: 150 });
    expect(sales[0]?.items[0]).toMatchObject({ inventoryLotId: lot.id, qtySold: 3 });
  });

  it("rolls back the whole sale when a lot lacks stock", async () => {
    const { inventoryRepository, salesService, lot } = await setup();

    await expect(
      salesService.createSale({
        sellDate: "2026-06-01",
        items: [
          { inventoryLotId: lot.id, qtySold: 2, actualSellPricePhpPerCopy: 150 },
          { inventoryLotId: lot.id, qtySold: 2, actualSellPricePhpPerCopy: 150 },
        ],
      }),
    ).rejects.toThrow(/not enough stock/);

    expect((await inventoryRepository.getById(lot.id)).qty).toBe(3);
    expect(await salesService.listSales()).toHaveLength(0);
  });
});
