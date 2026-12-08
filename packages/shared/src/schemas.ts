import { z } from "zod";
import {
  CONDITIONS,
  FOIL_TYPES,
  IMPORT_ROW_STATUSES,
  LANGUAGES,
  PRICE_BASES,
  PRICE_PROVIDERS,
  TCGPLAYER_MATCH_STATUSES,
  THEMES,
} from "./constants";

export const conditionSchema = z.enum(CONDITIONS);
export const foilTypeSchema = z.enum(FOIL_TYPES);
export const languageSchema = z.enum(LANGUAGES);
export const themeSchema = z.enum(THEMES);
export const priceProviderSchema = z.enum(PRICE_PROVIDERS);
export const importRowStatusSchema = z.enum(IMPORT_ROW_STATUSES);
export const tcgplayerMatchSchema = z.enum(TCGPLAYER_MATCH_STATUSES);
export const priceBasisSchema = z.enum(PRICE_BASES);

export const inventoryLotSchema = z.object({
  id: z.number(),
  scryfallId: z.string(),
  oracleId: z.string().nullable(),
  tcgplayerId: z.number().nullable(),
  /** TCGplayer lists foil-etched printings as their own product. */
  tcgplayerEtchedId: z.number().nullable(),
  /** The product actually used for pricing (etched id for etched lots). */
  tcgplayerProductId: z.number().nullable(),
  tcgplayerGroupId: z.number().nullable(),
  tcgplayerUrl: z.string().nullable(),
  tcgplayerMatch: tcgplayerMatchSchema,
  cardName: z.string(),
  setCode: z.string(),
  setName: z.string(),
  collectorNumber: z.string(),
  rarity: z.string(),
  colorIdentity: z.array(z.string()),
  imageUris: z.record(z.string()).nullable(),
  condition: conditionSchema,
  foilType: foilTypeSchema,
  language: languageSchema,
  qty: z.number().int().min(0),
  buyPricePhpPerCopy: z.number().min(0),
  purchaseDate: z.string(),
  multiplier: z.number().min(0),
  /** TCGplayer listed median (TCGCSV midPrice); the multiplier applies to this. */
  listedMedianUsd: z.number().nullable(),
  /** TCGplayer market price (recent sales); shown for reference. */
  marketPriceUsd: z.number().nullable(),
  lowPriceUsd: z.number().nullable(),
  suggestedPricePhp: z.number().nullable(),
  priceLastUpdated: z.string().nullable(),
  notes: z.string().nullable(),
  isSoldOut: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const createInventoryLotSchema = inventoryLotSchema
  .omit({
    id: true,
    tcgplayerEtchedId: true,
    tcgplayerProductId: true,
    tcgplayerGroupId: true,
    tcgplayerUrl: true,
    tcgplayerMatch: true,
    listedMedianUsd: true,
    marketPriceUsd: true,
    lowPriceUsd: true,
    suggestedPricePhp: true,
    priceLastUpdated: true,
    isSoldOut: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    qty: z.number().int().min(1),
    tcgplayerEtchedId: z.number().nullable().optional(),
  });

export const settingsSchema = z.object({
  default_multiplier: z.string(),
  price_refresh_hours: z.string(),
  default_language: z.string(),
  default_condition: z.string(),
  theme: themeSchema,
  price_provider: priceProviderSchema,
  future_tcgplayer_enabled: z.string(),
  condition_pct_nm: z.string().default("100"),
  condition_pct_lp: z.string().default("85"),
  condition_pct_mp: z.string().default("70"),
  condition_pct_hp: z.string().default("55"),
  condition_pct_dmg: z.string().default("40"),
});

export const saleItemInputSchema = z.object({
  inventoryLotId: z.number(),
  qtySold: z.number().int().min(1),
  actualSellPricePhpPerCopy: z.number().min(0),
  notes: z.string().optional(),
});

export const createSaleSchema = z.object({
  sellDate: z.string(),
  buyerOrChannel: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(saleItemInputSchema).min(1),
});
