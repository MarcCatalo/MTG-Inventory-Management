import type { CatalogCardSummary } from "@mtg-inventory/shared";

/** The tile's rendered width (7 or 5 across, 2 on phones), so the browser picks the right file. */
export const TILE_IMAGE_SIZES = "(max-width: 600px) 45vw, 170px";

/** Same candidates for the tile <img> and for preloading, so both resolve to the same file. */
export function tileImageSrcSet(card: Pick<CatalogCardSummary, "imageSmall" | "imageNormal">): string {
  return [
    card.imageSmall ? `${card.imageSmall} 146w` : null,
    card.imageNormal ? `${card.imageNormal} 488w` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The image the detail page shows first: the 488px "normal" scan (≈ the tile's own file on
 * most screens, so usually already cached) rather than the much larger "large" scan.
 */
export function detailImageUrl(card: Pick<CatalogCardSummary, "imageSmall" | "imageNormal">): string | null {
  return card.imageNormal ?? card.imageSmall;
}

function saveDataOn(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

/** Downloads tile images into the browser cache ahead of time; skipped under Data Saver. */
export function preloadTileImages(cards: CatalogCardSummary[], count: number): void {
  if (typeof Image === "undefined" || saveDataOn()) return;
  for (const card of cards.slice(0, count)) {
    const fallback = card.imageSmall ?? card.imageNormal;
    if (!fallback) continue;
    const image = new Image();
    image.decoding = "async";
    image.sizes = TILE_IMAGE_SIZES;
    image.srcset = tileImageSrcSet(card);
    image.src = fallback;
  }
}

/** Warms the detail page's first image; skipped under Data Saver. */
export function preloadImage(url: string | null): void {
  if (typeof Image === "undefined" || !url || saveDataOn()) return;
  const image = new Image();
  image.decoding = "async";
  image.src = url;
}
