import type { InventoryLot } from "@mtg-inventory/shared";
import { describe, expect, it } from "vitest";
import type { CustomerCatalogItem } from "./catalog";
import { mergeInventoryAvailability } from "./inventoryAvailability";

const catalogCard: CustomerCatalogItem = {
  id: "scryfall-bolt",
  scryfallId: "scryfall-bolt",
  name: "Lightning Bolt",
  setCode: "2XM",
  setName: "Double Masters",
  collectorNumber: "129",
  printing: "nonfoil",
  condition: "Unavailable",
  rarity: "uncommon",
  colors: ["R"],
  cardType: "Instant",
  manaValue: 1,
  pricePhp: 0,
  stock: 0,
  imageUrl: "https://cards.scryfall.io/normal/front/bolt.jpg",
  dateAdded: "2026-05-10"
};

const baseLot: InventoryLot = {
  id: 1,
  scryfallId: "scryfall-bolt",
  oracleId: null,
  tcgplayerId: null,
  cardName: "Lightning Bolt",
  setCode: "2XM",
  setName: "Double Masters",
  collectorNumber: "129",
  rarity: "uncommon",
  colorIdentity: ["R"],
  imageUris: null,
  condition: "NM",
  foilType: "nonfoil",
  language: "en",
  qty: 2,
  buyPricePhpPerCopy: 80,
  purchaseDate: "2026-05-01",
  multiplier: 50,
  marketPriceUsd: 2,
  suggestedPricePhp: 120,
  priceLastUpdated: "2026-05-20T00:00:00.000Z",
  notes: null,
  isSoldOut: false,
  createdAt: "2026-05-20T00:00:00.000Z",
  updatedAt: "2026-05-20T00:00:00.000Z"
};

describe("mergeInventoryAvailability", () => {
  it("uses admin inventory lots for customer stock, conditions, printings, and price", () => {
    const result = mergeInventoryAvailability([catalogCard], [
      baseLot,
      {
        ...baseLot,
        id: 2,
        condition: "LP",
        foilType: "foil",
        qty: 1,
        suggestedPricePhp: 180
      }
    ]);

    expect(result[0]).toMatchObject({
      stock: 3,
      condition: "NM, LP",
      printing: "nonfoil, foil",
      pricePhp: 120
    });
    expect(result[0]?.availableOptions).toEqual([
      {
        inventoryLotId: 1,
        condition: "NM",
        printing: "nonfoil",
        stock: 2,
        pricePhp: 120,
        setLabel: "2XM #129"
      },
      {
        inventoryLotId: 2,
        condition: "LP",
        printing: "foil",
        stock: 1,
        pricePhp: 180,
        setLabel: "2XM #129"
      }
    ]);
  });

  it("marks cards without active admin lots as out of stock", () => {
    const result = mergeInventoryAvailability([catalogCard], [
      { ...baseLot, qty: 0, isSoldOut: true }
    ]);

    expect(result[0]).toMatchObject({
      stock: 0,
      condition: "Unavailable",
      pricePhp: 0,
      availableOptions: []
    });
  });

  it("adds active admin inventory lots even when they are not in the current Scryfall page", () => {
    const result = mergeInventoryAvailability([], [
      baseLot,
      { ...baseLot, id: 2, condition: "LP", qty: 1, suggestedPricePhp: 150 }
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      name: "Lightning Bolt",
      scryfallId: "scryfall-bolt",
      stock: 3,
      condition: "NM, LP",
      printing: "nonfoil",
      pricePhp: 120
    });
  });
});
