import { useEffect, useId, useRef, useState } from "react";
import type { CatalogCardSummary } from "@mtg-inventory/shared";
import { languageBadge, toCartItem, type CartItem } from "./cart";
import { detailImageUrl, TILE_IMAGE_SIZES, tileImageSrcSet } from "./catalogImages";

type CatalogTileProps = {
  card: CatalogCardSummary;
  eager: boolean;
  /** First row: ask the browser to fetch these before anything else. */
  priority?: boolean;
  onOpen: (scryfallId: string) => void;
  /** Pointer rested on the tile: prefetch its detail data and detail image. */
  onHover: (scryfallId: string, detailImage: string | null) => void;
  onAdd: (item: Omit<CartItem, "quantity">) => void;
  /** One stocked printing with several conditions/finishes: let the shopper pick in a dialog. */
  onChooseOptions: (card: CatalogCardSummary) => void;
};

const HOVER_PREFETCH_MS = 100;

function formatPeso(value: number): string {
  return `₱${value.toLocaleString("en-US")}`;
}

export function CatalogTile({ card, eager, priority = false, onOpen, onHover, onAdd, onChooseOptions }: CatalogTileProps) {
  const titleId = useId();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const inStock = card.stockQty > 0;
  // Grouped tile covering several stocked printings: the shopper picks one on the card page.
  const severalPrintings = card.inStockPrintingCount > 1;

  // A cached image can finish before React attaches onLoad; don't leave it invisible.
  const imageRef = (node: HTMLImageElement | null) => {
    if (node?.complete && !loaded) setLoaded(true);
  };

  function clearHover() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  }

  useEffect(() => clearHover, []);

  function handleAdd() {
    if (card.soleOption) onAdd(toCartItem(card, card.soleOption));
    else if (severalPrintings) onOpen(card.scryfallId);
    else onChooseOptions(card);
  }

  const srcSet = tileImageSrcSet(card);
  const src = card.imageSmall ?? card.imageNormal;
  const foreign = card.languages.map(languageBadge).find((badge) => badge !== null) ?? null;

  return (
    <article
      aria-labelledby={titleId}
      className={inStock ? "catalog-tile" : "catalog-tile out"}
      onPointerEnter={() => {
        clearHover();
        hoverTimer.current = setTimeout(() => onHover(card.scryfallId, detailImageUrl(card)), HOVER_PREFETCH_MS);
      }}
      onPointerLeave={clearHover}
    >
      <button
        aria-label={`View ${card.name}`}
        className="catalog-tile-image"
        onClick={() => onOpen(card.scryfallId)}
        tabIndex={-1}
        type="button"
      >
        {src ? (
          <img
            alt=""
            className={loaded ? "loaded" : undefined}
            decoding="async"
            fetchPriority={priority ? "high" : "auto"}
            height={204}
            loading={eager ? "eager" : "lazy"}
            onError={() => setLoaded(true)}
            onLoad={() => setLoaded(true)}
            ref={imageRef}
            sizes={TILE_IMAGE_SIZES}
            src={src}
            srcSet={srcSet}
            width={146}
          />
        ) : (
          <span className="catalog-tile-noimage" />
        )}
        {foreign ? <span className="catalog-tile-lang">{foreign}</span> : null}
      </button>
      <button className="catalog-tile-name" onClick={() => onOpen(card.scryfallId)} type="button">
        <h3 id={titleId}>{card.name}</h3>
      </button>
      <span className="catalog-tile-set">
        {card.setCode.toUpperCase()} #{card.collectorNumber}
      </span>
      {inStock ? (
        <>
          <span className="catalog-tile-option">
            {severalPrintings
              ? `${card.inStockPrintingCount} printings in stock`
              : card.soleOption
                ? `${card.soleOption.condition} · ${card.soleOption.finish}`
                : `${card.optionCount} options`}
          </span>
          <div className="catalog-tile-footer">
            <strong>
              {card.fromPricePhp === null
                ? null
                : severalPrintings || card.optionCount > 1
                  ? `from ${formatPeso(card.fromPricePhp)}`
                  : formatPeso(card.fromPricePhp)}
            </strong>
            <button aria-label={`Add ${card.name}`} className="button compact" onClick={handleAdd} type="button">
              Add
            </button>
          </div>
        </>
      ) : (
        <span className="catalog-tile-out">
          {card.printingCount > 1 ? `Out of stock · ${card.printingCount} printings` : "Out of stock"}
        </span>
      )}
    </article>
  );
}
