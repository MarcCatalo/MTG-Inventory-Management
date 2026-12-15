import { z } from "zod";
import { CONDITIONS, FOIL_TYPES } from "./constants";

export const CATALOG_COLORS = ["W", "U", "B", "R", "G"] as const;
export const CATALOG_COLOR_MODES = ["includes", "atmost", "exactly"] as const;
export const CATALOG_PRINTING_MODES = ["grouped", "all"] as const;
export const CATALOG_SORTS = [
  "newest",
  "name-asc",
  "name-desc",
  "price-asc",
  "price-desc",
  "mv-asc",
  "mv-desc",
  "release-desc",
] as const;
/** Storefront grid: 7 columns x 5 rows. */
export const CATALOG_PAGE_SIZE = 35;
/** Most other printings listed on a card page. */
export const CATALOG_DETAIL_PRINTINGS = 100;
/** Deepest page reachable by paging (~12,000 cards at 35 per page); narrower filters reach the rest. */
export const CATALOG_MAX_PAGE = 343;
export const CATALOG_MAX_PAGE_SIZE = 60;

/** Query strings send lists as "U,B" (or repeated keys → arrays); empty entries are dropped. */
function toList(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  const parts = (Array.isArray(value) ? value : [value])
    .flatMap((v) => (typeof v === "string" ? v.split(",") : [v]))
    .map((v) => (typeof v === "string" ? v.trim() : v))
    .filter((v) => v !== "");
  return parts.length > 0 ? parts : undefined;
}

export const CATALOG_MAX_LIST_VALUES = 10;

function listOf<T extends z.ZodTypeAny>(item: T) {
  return z.preprocess(
    toList,
    z
      .array(item)
      .max(CATALOG_MAX_LIST_VALUES, `A filter accepts at most ${CATALOG_MAX_LIST_VALUES} values`)
      .optional(),
  );
}

/** "" or null from a query string means "not set", not 0. */
function blankToUndefined(value: unknown): unknown {
  return value === "" || value === null ? undefined : value;
}

function toBoolean(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const v = value.trim().toLowerCase();
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  if (v === "") return undefined;
  return value;
}

const flag = z.preprocess(toBoolean, z.boolean().optional());

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  colors: listOf(z.enum(CATALOG_COLORS)),
  colorMode: z.enum(CATALOG_COLOR_MODES).default("includes"),
  colorless: flag,
  multicolor: flag,
  rarity: listOf(z.string()),
  finish: listOf(z.enum(FOIL_TYPES)),
  condition: listOf(z.enum(CONDITIONS)),
  format: listOf(z.string()),
  set: listOf(z.string()),
  type: listOf(z.string()),
  minPrice: z.preprocess(blankToUndefined, z.coerce.number().min(0).optional()),
  maxPrice: z.preprocess(blankToUndefined, z.coerce.number().min(0).optional()),
  inStock: z.preprocess(toBoolean, z.boolean().default(true)),
  /** grouped: one tile per card (all its printings); all: one tile per printing. */
  printings: z.enum(CATALOG_PRINTING_MODES).default("grouped"),
  sort: z.enum(CATALOG_SORTS).default("newest"),
  page: z.coerce
    .number()
    .int()
    .default(1)
    .transform((n) => Math.min(CATALOG_MAX_PAGE, Math.max(1, n))),
  pageSize: z.coerce.number().int().min(1).max(CATALOG_MAX_PAGE_SIZE).default(CATALOG_PAGE_SIZE),
});

export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

export interface CatalogLotOption {
  inventoryLotId: number;
  condition: string;
  finish: string;
  language: string;
  qty: number;
  pricePhp: number;
}

export interface CatalogCardSummary {
  scryfallId: string;
  name: string;
  setCode: string;
  setName: string;
  collectorNumber: string;
  rarity: string;
  imageSmall: string | null;
  imageNormal: string | null;
  /** 336 px WebP copy on our image host; null until made (or while the scan has changed since). */
  imageTile: string | null;
  stockQty: number;
  /** Null when stockQty is 0. */
  fromPricePhp: number | null;
  optionCount: number;
  conditions: string[];
  finishes: string[];
  languages: string[];
  /** Set only when optionCount is 1: the matching lot with the most qty. */
  soleOption: CatalogLotOption | null;
  /**
   * Grouped mode: matching printings of this card (the tile shows the representative one,
   * and stockQty/fromPricePhp cover all of them). Always 1 in "all printings" mode.
   */
  printingCount: number;
  /** How many of those printings have stock. */
  inStockPrintingCount: number;
}

export interface CatalogPage {
  items: CatalogCardSummary[];
  total: number;
  page: number;
  pageSize: number;
  /** min(CATALOG_MAX_PAGE, ceil(total / pageSize)) */
  totalPages: number;
  version: number;
}

export interface CatalogCardDetail {
  card: CatalogCardSummary & {
    typeLine: string | null;
    manaValue: number | null;
    colorIdentity: string[];
    legalFormats: string[];
    imageLarge: string | null;
    /** "YYYY-MM-DD" */
    releasedAt: string | null;
  };
  /** One entry per in-stock lot, cheapest first. */
  options: CatalogLotOption[];
  /**
   * Every other printing of this card (same oracle id), in stock or not: in-stock first by
   * price, then newest release. At most CATALOG_DETAIL_PRINTINGS entries.
   */
  otherPrintings: CatalogCardSummary[];
  /** How many other printings exist in total (may exceed otherPrintings.length). */
  otherPrintingCount: number;
  version: number;
}

export interface CatalogMeta {
  version: number;
  /** Newest release first. releasedAt is "YYYY-MM-DD". */
  sets: { code: string; name: string; releasedAt: string | null }[];
  types: string[];
  formats: string[];
  rarities: string[];
}
