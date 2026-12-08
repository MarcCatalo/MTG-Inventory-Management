import { describe, expect, it } from "vitest";
import {
  calculateRealizedPnlPhp,
  calculateSellingPricePhp,
  calculateSuggestedPricePhp,
  conditionPctFromSettings,
  roundPhpToNearestTen,
} from "./pricing";

describe("PHP pricing rules", () => {
  it("rounds PHP prices to the nearest ten with 5 and up rounded upward", () => {
    expect(roundPhpToNearestTen(354)).toBe(350);
    expect(roundPhpToNearestTen(355)).toBe(360);
    expect(roundPhpToNearestTen(356)).toBe(360);
    expect(roundPhpToNearestTen(360)).toBe(360);
    expect(roundPhpToNearestTen(364)).toBe(360);
    expect(roundPhpToNearestTen(365)).toBe(370);
  });

  it("calculates raw and rounded suggested PHP sell prices", () => {
    expect(calculateSuggestedPricePhp(6.25, 57)).toEqual({
      raw: 356.25,
      rounded: 360,
    });
  });

  it("calculates realized PHP profit or loss by quantity sold", () => {
    expect(calculateRealizedPnlPhp(500, 350, 2)).toBe(300);
    expect(calculateRealizedPnlPhp(250, 300, 3)).toBe(-150);
  });

  it("prices from the listed median, adjusted for condition", () => {
    expect(
      calculateSellingPricePhp({
        listedMedianUsd: 4.8,
        marketPriceUsd: 4.11,
        conditionPct: 100,
        multiplier: 57,
      }),
    ).toEqual({ raw: 273.6, rounded: 270, basis: "listed_median", baseUsd: 4.8 });

    expect(
      calculateSellingPricePhp({
        listedMedianUsd: 4.8,
        marketPriceUsd: 4.11,
        conditionPct: 85,
        multiplier: 50,
      }),
    ).toMatchObject({ raw: 204, rounded: 200 });
  });

  it("falls back to market price only when there is no listed median", () => {
    expect(
      calculateSellingPricePhp({
        listedMedianUsd: null,
        marketPriceUsd: 4.11,
        conditionPct: 100,
        multiplier: 50,
      }),
    ).toMatchObject({ basis: "market", rounded: 210 });
    expect(
      calculateSellingPricePhp({
        listedMedianUsd: null,
        marketPriceUsd: null,
        conditionPct: 100,
        multiplier: 50,
      }),
    ).toBeNull();
  });

  it("reads condition percentages from settings with defaults", () => {
    expect(
      conditionPctFromSettings({ condition_pct_lp: "90", condition_pct_mp: "oops" }),
    ).toEqual({ NM: 100, LP: 90, MP: 70, HP: 55, DMG: 40 });
  });
});
