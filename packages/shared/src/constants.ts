export const CONDITIONS = ["NM", "LP", "MP", "HP", "DMG"] as const;
export const FOIL_TYPES = ["nonfoil", "foil", "etched"] as const;
export const THEMES = ["light", "dark", "system"] as const;
export const PRICE_PROVIDERS = ["scryfall", "tcgplayer", "tcgcsv"] as const;

/**
 * How an inventory lot was tied to a TCGplayer product:
 * - pending: not matched yet
 * - exact: Scryfall's TCGplayer product id, found in the expected set
 * - approximate: matched by card name (and number) within the set; worth a check
 * - manual: picked or confirmed by the admin; never re-matched automatically
 * - unmatched: no confident match; the lot stays unpriced until linked
 */
export const TCGPLAYER_MATCH_STATUSES = [
  "pending",
  "exact",
  "approximate",
  "manual",
  "unmatched",
] as const;

export const PRICE_BASES = ["listed_median", "market"] as const;

/** Default % of the listed median each condition sells for. */
export const DEFAULT_CONDITION_PCT = {
  NM: 100,
  LP: 85,
  MP: 70,
  HP: 55,
  DMG: 40,
} as const;
export const IMPORT_ROW_STATUSES = [
  "ready",
  "imported",
  "needs_printing",
  "missing_required_field",
  "invalid_quantity",
  "price_unavailable",
  "failed",
] as const;

export const LANGUAGES = [
  "en",
  "ja",
  "de",
  "fr",
  "it",
  "es",
  "pt",
  "ru",
  "ko",
  "zhs",
  "zht",
] as const;

export const DEFAULT_SETTINGS = {
  default_multiplier: "50",
  price_refresh_hours: "24",
  default_language: "en",
  default_condition: "NM",
  theme: "system",
  price_provider: "tcgcsv",
  future_tcgplayer_enabled: "false",
  condition_pct_nm: "100",
  condition_pct_lp: "85",
  condition_pct_mp: "70",
  condition_pct_hp: "55",
  condition_pct_dmg: "40",
} as const;
