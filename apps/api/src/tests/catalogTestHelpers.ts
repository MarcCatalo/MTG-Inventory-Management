import type { Db } from "../db/connection";
import { normalizeName, type CatalogRow } from "../catalog/scryfallBulk";
import { InventoryRepository } from "../repositories/inventoryRepository";

export function card(id: string, name: string, overrides: Partial<CatalogRow> = {}): CatalogRow {
  return {
    scryfallId: id,
    oracleId: `oracle-${id}`,
    name,
    nameSearch: normalizeName(name),
    setCode: "mh2",
    setName: "Modern Horizons 2",
    setType: "draft_innovation",
    collectorNumber: "1",
    collectorNumberSort: 1,
    lang: "en",
    rarity: "common",
    colors: [],
    colorIdentity: [],
    manaValue: 2,
    typeLine: "Artifact",
    primaryTypes: ["Artifact"],
    finishes: ["nonfoil"],
    legalFormats: ["modern"],
    imageSmall: null,
    imageNormal: null,
    imageLarge: null,
    releasedAt: "2021-06-18",
    source: "scryfall_bulk",
    ...overrides,
  };
}

export interface LotSpec {
  condition?: "NM" | "LP" | "MP" | "HP" | "DMG";
  foilType?: "nonfoil" | "foil" | "etched";
  language?: "en" | "ja";
  qty?: number;
  price: number;
  createdAt?: string;
}

export async function addLot(db: Db, scryfallId: string, spec: LotSpec) {
  const lot = await new InventoryRepository(db).create({
    scryfallId,
    oracleId: null,
    tcgplayerId: null,
    cardName: `Card ${scryfallId}`,
    setCode: "mh2",
    setName: "Modern Horizons 2",
    collectorNumber: "1",
    rarity: "common",
    colorIdentity: [],
    imageUris: null,
    condition: spec.condition ?? "NM",
    foilType: spec.foilType ?? "nonfoil",
    language: spec.language ?? "en",
    qty: spec.qty ?? 1,
    buyPricePhpPerCopy: 1,
    purchaseDate: "2026-05-13",
    multiplier: 50,
    notes: null,
  });
  await db.query("UPDATE inventory_lots SET suggested_price_php = $1, created_at = $2 WHERE id = $3", [
    spec.price,
    spec.createdAt ?? "2026-01-01 00:00:00",
    lot.id,
  ]);
  return lot;
}
