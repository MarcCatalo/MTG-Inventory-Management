import { describe, expect, it } from "vitest";
import { tileImageSrc, tileImageSrcSet } from "./catalogImages";

const scryfall = { imageSmall: "https://cards.scryfall.io/small/a.jpg", imageNormal: "https://cards.scryfall.io/normal/a.jpg" };

describe("tile images", () => {
  it("offers our 336 px WebP copy between Scryfall's small and normal scans, and uses it as the fallback", () => {
    const card = { ...scryfall, imageTile: "https://img.example/tiles/a-1234567890.webp" };
    expect(tileImageSrcSet(card)).toBe(
      "https://cards.scryfall.io/small/a.jpg 146w, https://img.example/tiles/a-1234567890.webp 336w, https://cards.scryfall.io/normal/a.jpg 488w",
    );
    expect(tileImageSrc(card)).toBe("https://img.example/tiles/a-1234567890.webp");
  });

  it("falls back to Scryfall's scans when there is no copy yet", () => {
    const card = { ...scryfall, imageTile: null };
    expect(tileImageSrcSet(card)).toBe("https://cards.scryfall.io/small/a.jpg 146w, https://cards.scryfall.io/normal/a.jpg 488w");
    expect(tileImageSrc(card)).toBe("https://cards.scryfall.io/small/a.jpg");
  });
});
