import { DEFAULT_CONDITION_PCT } from "./constants";

export interface SuggestedPricePhp {
  raw: number;
  rounded: number;
}

export function roundPhpToNearestTen(value: number): number {
  return Math.round(value / 10) * 10;
}

export function calculateSuggestedPricePhp(
  marketPriceUsd: number,
  multiplier: number,
): SuggestedPricePhp {
  const raw = Number((marketPriceUsd * multiplier).toFixed(2));
  return {
    raw,
    rounded: roundPhpToNearestTen(raw),
  };
}

export type ConditionPct = Record<keyof typeof DEFAULT_CONDITION_PCT, number>;

export interface SellingPricePhp extends SuggestedPricePhp {
  basis: "listed_median" | "market";
  baseUsd: number;
}

/**
 * Selling price in PHP for one copy:
 * (listed median, or market price if no median) x condition % x multiplier,
 * rounded to the nearest 10 PHP. Returns null when there is no USD price.
 */
export function calculateSellingPricePhp(input: {
  listedMedianUsd: number | null;
  marketPriceUsd: number | null;
  conditionPct: number;
  multiplier: number;
}): SellingPricePhp | null {
  const basis =
    input.listedMedianUsd !== null
      ? "listed_median"
      : input.marketPriceUsd !== null
        ? "market"
        : null;
  if (basis === null) {
    return null;
  }

  const baseUsd = (basis === "listed_median"
    ? input.listedMedianUsd
    : input.marketPriceUsd) as number;
  const adjustedUsd = (baseUsd * input.conditionPct) / 100;
  return { ...calculateSuggestedPricePhp(adjustedUsd, input.multiplier), basis, baseUsd };
}

/** Reads the per-condition percentages out of the settings map. */
export function conditionPctFromSettings(
  settings: Partial<Record<string, string>>,
): ConditionPct {
  const read = (key: keyof ConditionPct): number => {
    const value = Number(settings[`condition_pct_${key.toLowerCase()}`]);
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_CONDITION_PCT[key];
  };
  return { NM: read("NM"), LP: read("LP"), MP: read("MP"), HP: read("HP"), DMG: read("DMG") };
}

export function calculateRealizedPnlPhp(
  actualSellPricePhpPerCopy: number,
  buyPricePhpPerCopy: number,
  qtySold: number,
): number {
  return Number(
    ((actualSellPricePhpPerCopy - buyPricePhpPerCopy) * qtySold).toFixed(2),
  );
}

export function calculateUnrealizedPnlPhp(
  suggestedPricePhpPerCopy: number,
  buyPricePhpPerCopy: number,
  qtyOwned: number,
): number {
  return Number(
    ((suggestedPricePhpPerCopy - buyPricePhpPerCopy) * qtyOwned).toFixed(2),
  );
}

export function isPriceStale(
  priceLastUpdatedIso: string | null | undefined,
  refreshHours: number,
  now: Date = new Date(),
): boolean {
  if (!priceLastUpdatedIso) {
    return true;
  }

  const updatedAt = new Date(priceLastUpdatedIso);
  if (Number.isNaN(updatedAt.getTime())) {
    return true;
  }

  const ageMs = now.getTime() - updatedAt.getTime();
  return ageMs >= refreshHours * 60 * 60 * 1000;
}
