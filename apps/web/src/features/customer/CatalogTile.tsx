import { useEffect, useId, useRef } from "react";
import type { CatalogCardSummary } from "@mtg-inventory/shared";
import { languageBadge, toCartItem, type CartItem } from "./cart";

type CatalogTileProps = {
  card: CatalogCardSummary;
  eager: boolean;
  onOpen: (scryfallId: string) => void;
  onHover: (scryfallId: string) => void;
  onAdd: (item: Omit<CartItem, "quantity">) => void;
};

const HOVER_PREFETCH_MS = 100;

function formatPeso(value: number): string {
  return `₱${value.toLocaleString("en-US")}`;
}

export function CatalogTile({ card, eager, onOpen, onHover, onAdd }: CatalogTileProps) {
  const titleId = useId();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inStock = card.stockQty > 0;

  function clearHover() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  }

  useEffect(() => clearHover, []);

  function handleAdd() {
    if (card.soleOption) onAdd(toCartItem(card, card.soleOption));
    else onOpen(card.scryfallId);
  }

  const srcSet = [
    card.imageSmall ? `${card.imageSmall} 146w` : null,
    card.imageNormal ? `${card.imageNormal} 488w` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const src = card.imageSmall ?? card.imageNormal;
  const foreign = card.languages.map(languageBadge).find((badge) => badge !== null) ?? null;

  return (
    <article
      aria-labelledby={titleId}
      className={inStock ? "catalog-tile" : "catalog-tile out"}
      onPointerEnter={() => {
        clearHover();
        hoverTimer.current = setTimeout(() => onHover(card.scryfallId), HOVER_PREFETCH_MS);
      }}
      onPointerLeave={clearHover}
    >
      <button className="catalog-tile-image" onClick={() => onOpen(card.scryfallId)} tabIndex={-1} type="button">
        {src ? (
          <img
            alt=""
            decoding="async"
            height={204}
            loading={eager ? "eager" : "lazy"}
            sizes="(max-width: 600px) 45vw, 230px"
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
            {card.soleOption ? `${card.soleOption.condition} · ${card.soleOption.finish}` : `${card.optionCount} options`}
          </span>
          <div className="catalog-tile-footer">
            <strong>
              {card.fromPricePhp === null
                ? null
                : card.optionCount > 1
                  ? `from ${formatPeso(card.fromPricePhp)}`
                  : formatPeso(card.fromPricePhp)}
            </strong>
            <button aria-label={`Add ${card.name}`} className="button compact" onClick={handleAdd} type="button">
              Add
            </button>
          </div>
        </>
      ) : (
        <span className="catalog-tile-out">Out of stock</span>
      )}
    </article>
  );
}
