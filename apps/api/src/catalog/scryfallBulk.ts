export const CATALOG_LANGS = ["en"] as const;

const EXCLUDED_LAYOUTS = new Set(["token", "double_faced_token", "emblem", "art_series"]);
const EXCLUDED_SET_TYPES = new Set(["token", "memorabilia", "minigame"]);
const PRIMARY_TYPE_WORDS = [
  "Artifact",
  "Battle",
  "Creature",
  "Enchantment",
  "Instant",
  "Land",
  "Planeswalker",
  "Sorcery",
  "Kindred",
  "Tribal",
];

interface ScryfallImageUris {
  small?: string;
  normal?: string;
  large?: string;
}

interface ScryfallCardFace {
  name?: string;
  type_line?: string;
  colors?: string[];
  image_uris?: ScryfallImageUris;
}

export interface ScryfallBulkCard {
  id: string;
  oracle_id?: string;
  name: string;
  lang: string;
  digital: boolean;
  games: string[];
  layout: string;
  set: string;
  set_name: string;
  set_type: string;
  collector_number: string;
  rarity: string;
  colors?: string[];
  color_identity: string[];
  cmc?: number;
  type_line?: string;
  finishes: string[];
  legalities: Record<string, string>;
  image_uris?: ScryfallImageUris;
  card_faces?: ScryfallCardFace[];
  released_at: string;
}

export interface CatalogRow {
  scryfallId: string;
  oracleId: string | null;
  name: string;
  nameSearch: string;
  setCode: string;
  setName: string;
  setType: string | null;
  collectorNumber: string;
  collectorNumberSort: number | null;
  lang: string;
  rarity: string;
  colors: string[];
  colorIdentity: string[];
  manaValue: number | null;
  typeLine: string | null;
  primaryTypes: string[];
  finishes: string[];
  legalFormats: string[];
  imageSmall: string | null;
  imageNormal: string | null;
  imageLarge: string | null;
  releasedAt: string | null;
  source: "scryfall_bulk" | "inventory";
}

export function normalizeName(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[æÆ]/g, "ae")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function isCatalogPrinting(card: ScryfallBulkCard): boolean {
  return (
    (CATALOG_LANGS as readonly string[]).includes(card.lang) &&
    !card.digital &&
    card.games.includes("paper") &&
    !EXCLUDED_LAYOUTS.has(card.layout) &&
    !EXCLUDED_SET_TYPES.has(card.set_type)
  );
}

function primaryTypesOf(typeLine: string | null): string[] {
  if (!typeLine) return [];
  const front = typeLine.split("—")[0] ?? "";
  const words = front.split(/\s+/);
  return PRIMARY_TYPE_WORDS.filter((t) => words.includes(t));
}

function collectorSort(collectorNumber: string): number | null {
  const match = /\d+/.exec(collectorNumber);
  return match ? Number.parseInt(match[0], 10) : null;
}

export function toCatalogRow(
  card: ScryfallBulkCard,
  source: "scryfall_bulk" | "inventory" = "scryfall_bulk",
): CatalogRow {
  const front = card.card_faces?.[0];
  const images = card.image_uris ?? front?.image_uris;
  const typeLine = front?.type_line ?? card.type_line ?? null;
  return {
    scryfallId: card.id,
    oracleId: card.oracle_id ?? null,
    name: card.name,
    nameSearch: normalizeName(card.name),
    setCode: card.set,
    setName: card.set_name,
    setType: card.set_type ?? null,
    collectorNumber: card.collector_number,
    collectorNumberSort: collectorSort(card.collector_number),
    lang: card.lang,
    rarity: card.rarity,
    colors: card.colors ?? front?.colors ?? [],
    colorIdentity: card.color_identity ?? [],
    manaValue: card.cmc ?? null,
    typeLine,
    primaryTypes: primaryTypesOf(typeLine),
    finishes: card.finishes ?? [],
    legalFormats: Object.entries(card.legalities ?? {})
      .filter(([, v]) => v === "legal" || v === "restricted")
      .map(([k]) => k),
    imageSmall: images?.small ?? null,
    imageNormal: images?.normal ?? null,
    imageLarge: images?.large ?? null,
    releasedAt: card.released_at ?? null,
    source,
  };
}
