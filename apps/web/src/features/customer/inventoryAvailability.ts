import type { InventoryLot } from "@mtg-inventory/shared";
import type { CustomerCatalogItem, CustomerCatalogOption } from "./catalog";

export function mergeInventoryAvailability(
  cards: CustomerCatalogItem[],
  lots: InventoryLot[]
): CustomerCatalogItem[] {
  const lotsByScryfallId = new Map<string, InventoryLot[]>();

  for (const lot of lots) {
    const existing = lotsByScryfallId.get(lot.scryfallId) ?? [];
    existing.push(lot);
    lotsByScryfallId.set(lot.scryfallId, existing);
  }

  const mergedCards = cards.map((card) => {
    const matchingLots = lotsByScryfallId.get(card.scryfallId ?? card.id) ?? [];
    return applyAvailability(card, matchingLots);
  });

  const existingScryfallIds = new Set(cards.map((card) => card.scryfallId ?? card.id));
  const addedInventoryOnlyIds = new Set<string>();
  const inventoryOnlyCards = lots
    .filter((lot) => {
      if (lot.qty <= 0 || lot.isSoldOut || existingScryfallIds.has(lot.scryfallId)) {
        return false;
      }

      if (addedInventoryOnlyIds.has(lot.scryfallId)) {
        return false;
      }

      addedInventoryOnlyIds.add(lot.scryfallId);
      return true;
    })
    .map((lot) => applyAvailability(toCatalogCard(lot), lotsByScryfallId.get(lot.scryfallId) ?? []));

  return [...inventoryOnlyCards, ...mergedCards];
}

function applyAvailability(card: CustomerCatalogItem, lots: InventoryLot[]): CustomerCatalogItem {
  const availableOptions = lots
    .filter((lot) => lot.qty > 0 && !lot.isSoldOut)
    .map(toCatalogOption)
    .sort((left, right) => left.pricePhp - right.pricePhp);

  if (availableOptions.length === 0) {
    return {
      ...card,
      condition: "Unavailable",
      printing: card.printing,
      pricePhp: 0,
      stock: 0,
      availableOptions: []
    };
  }

  return {
    ...card,
    condition: uniqueLabels(availableOptions.map((option) => option.condition)).join(", "),
    printing: uniqueLabels(availableOptions.map((option) => option.printing)).join(", "),
    pricePhp: availableOptions[0]?.pricePhp ?? 0,
    stock: availableOptions.reduce((total, option) => total + option.stock, 0),
    availableOptions
  };
}

function toCatalogOption(lot: InventoryLot): CustomerCatalogOption {
  return {
    inventoryLotId: lot.id,
    condition: lot.condition,
    printing: lot.foilType,
    stock: lot.qty,
    pricePhp: lot.suggestedPricePhp ?? lot.buyPricePhpPerCopy,
    setLabel: `${lot.setCode} #${lot.collectorNumber}`
  };
}

function uniqueLabels(values: string[]): string[] {
  return [...new Set(values)];
}

function toCatalogCard(lot: InventoryLot): CustomerCatalogItem {
  return {
    id: `${lot.scryfallId}-${lot.foilType}-${lot.condition.toLowerCase()}-lot-${lot.id}`,
    scryfallId: lot.scryfallId,
    name: lot.cardName,
    setCode: lot.setCode.toUpperCase(),
    setName: lot.setName,
    collectorNumber: lot.collectorNumber,
    printing: lot.foilType,
    condition: lot.condition,
    rarity: lot.rarity,
    colors: lot.colorIdentity,
    cardType: "Inventory single",
    manaValue: 0,
    pricePhp: lot.suggestedPricePhp ?? lot.buyPricePhpPerCopy,
    stock: lot.qty,
    imageUrl: lot.imageUris?.normal ?? lot.imageUris?.small ?? "",
    dateAdded: lot.createdAt
  };
}
