import type { CatalogCardSummary } from "@mtg-inventory/shared";
import { formatPhp } from "./cart";
import { tileImageSrc, tileImageSrcSet } from "./catalogImages";

/** Printing tiles are 3–4 across the detail panel (2 on phones). */
const PRINTING_TILE_SIZES = "(max-width: 600px) 45vw, 150px";

type PrintingTileProps = {
  printing: CatalogCardSummary;
  onSelect: (printing: CatalogCardSummary) => void;
};

/** Compact catalog-style tile for one printing on the card page; dimmed when out of stock. */
export function PrintingTile({ printing, onSelect }: PrintingTileProps) {
  const inStock = printing.stockQty > 0 && printing.fromPricePhp !== null;
  const setLabel = `${printing.setCode.toUpperCase()} #${printing.collectorNumber}`;
  const price =
    printing.fromPricePhp === null
      ? null
      : printing.optionCount > 1
        ? `from ${formatPhp(printing.fromPricePhp)}`
        : formatPhp(printing.fromPricePhp);
  const src = tileImageSrc(printing);

  return (
    <li>
      <button
        aria-label={
          inStock
            ? `${printing.setName} ${setLabel}, ${price}, ${printing.stockQty} in stock`
            : `${printing.setName} ${setLabel}, out of stock`
        }
        className={inStock ? "printing-tile" : "printing-tile out"}
        onClick={() => onSelect(printing)}
        type="button"
      >
        {src ? (
          <img
            alt=""
            decoding="async"
            height={204}
            loading="lazy"
            sizes={PRINTING_TILE_SIZES}
            src={src}
            srcSet={tileImageSrcSet(printing)}
            width={146}
          />
        ) : (
          <span className="printing-tile-noimage" />
        )}
        <strong className="printing-tile-set">{printing.setName}</strong>
        <span className="printing-tile-meta">{setLabel}</span>
        {inStock ? (
          <span className="printing-tile-price">
            <strong>{price}</strong>
            <span>{printing.stockQty} in stock</span>
          </span>
        ) : (
          <span className="printing-tile-meta">Out of stock</span>
        )}
      </button>
    </li>
  );
}
