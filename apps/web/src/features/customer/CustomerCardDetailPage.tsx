import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import type { CatalogCardSummary } from "@mtg-inventory/shared";
import { AddToCartModal } from "./AddToCartModal";
import type { CartItem } from "./cart";
import { formatPhp } from "./cart";
import { detailImageUrl } from "./catalogImages";
import { PrintingTile } from "./PrintingTile";
import { useCachedCardSummary, useCatalogCard } from "./useCatalog";

/** The detail image shows at most ~360px wide; "large" (672px) is only worth it on dense screens. */
const DETAIL_IMAGE_SIZES = "(max-width: 900px) 90vw, 360px";

type CustomerCardDetailPageProps = {
  scryfallId: string;
  onAddToCart: (item: Omit<CartItem, "quantity">) => void;
  onBackToCatalog: () => void;
  onViewDetails: (scryfallId: string) => void;
};

export function CustomerCardDetailPage({
  scryfallId,
  onAddToCart,
  onBackToCatalog,
  onViewDetails
}: CustomerCardDetailPageProps) {
  const query = useCatalogCard(scryfallId);
  const cachedSummary = useCachedCardSummary(scryfallId);
  const [choosing, setChoosing] = useState<CatalogCardSummary | null>(null);

  if (query.isError) {
    return (
      <section className="panel empty-state page-motion">
        <h2>Card not found</h2>
        <p className="muted">Return to the catalog and choose another printing.</p>
        <button className="button button-primary" onClick={onBackToCatalog} type="button">
          Back to catalog
        </button>
      </section>
    );
  }

  if (!query.data) {
    // Draw what the catalog page already knows right away; options and prices follow.
    return (
      <section aria-busy="true" className="detail-layout page-motion">
        <div className="detail-image-rail">
          {cachedSummary ? <DetailImage card={cachedSummary} /> : <div className="detail-image detail-image-placeholder" />}
        </div>
        <div className="detail-panel">
          <button className="text-link back-link" onClick={onBackToCatalog} type="button">
            <ArrowLeft size={16} />
            Back to catalog
          </button>
          {cachedSummary ? (
            <>
              <p className="eyebrow">{cachedSummary.setName} - {cachedSummary.rarity}</p>
              <h1>{cachedSummary.name}</h1>
              <div className="detail-price-line">
                <span>{cachedSummary.setCode.toUpperCase()} #{cachedSummary.collectorNumber}</span>
              </div>
            </>
          ) : null}
          <p className="muted detail-loading">Loading options and prices…</p>
        </div>
      </section>
    );
  }

  const { card, options, otherPrintings, otherPrintingCount } = query.data;
  const inStock = options.length > 0;
  // In-stock printings (this one first) are bought from a dialog; the rest link to their own page.
  const stockedOthers = otherPrintings.filter((printing) => printing.stockQty > 0);
  const available = inStock ? [card, ...stockedOthers] : stockedOthers;
  const unstocked = otherPrintings.filter((printing) => printing.stockQty === 0);
  const unstockedTotal = otherPrintingCount - stockedOthers.length;

  return (
    <section className="detail-layout page-motion">
      <div className="detail-image-rail">
        <DetailImage card={card} />
        <div className={inStock ? "stock-chip detail-stock in-stock" : "stock-chip detail-stock out-stock"}>
          {inStock ? `${card.stockQty} in stock` : "Out of stock"}
        </div>
      </div>
      <div className="detail-panel">
        <button className="text-link back-link" onClick={onBackToCatalog} type="button">
          <ArrowLeft size={16} />
          Back to catalog
        </button>
        <p className="eyebrow">{card.setName} - {card.rarity}</p>
        <h1>{card.name}</h1>
        <div className="detail-price-line">
          {inStock && card.fromPricePhp !== null ? (
            <strong>{options.length > 1 ? `from ${formatPhp(card.fromPricePhp)}` : formatPhp(card.fromPricePhp)}</strong>
          ) : null}
          <span>{card.setCode.toUpperCase()} #{card.collectorNumber}</span>
        </div>
        <dl className="meta-grid">
          {card.typeLine ? <div><dt>Type</dt><dd>{card.typeLine}</dd></div> : null}
          {card.manaValue !== null ? <div><dt>Mana value</dt><dd>{card.manaValue}</dd></div> : null}
        </dl>
        {available.length > 0 ? (
          <>
            <h2>Available options</h2>
            <ul aria-label="Available options" className="printing-grid">
              {available.map((printing) => (
                <PrintingTile key={printing.scryfallId} onSelect={setChoosing} printing={printing} />
              ))}
            </ul>
          </>
        ) : null}
        {unstocked.length > 0 ? (
          <>
            <h2>Other printings ({unstockedTotal})</h2>
            <ul aria-label="Other printings" className="printing-grid">
              {unstocked.map((printing) => (
                <PrintingTile
                  key={printing.scryfallId}
                  onSelect={(selected) => onViewDetails(selected.scryfallId)}
                  printing={printing}
                />
              ))}
            </ul>
            {unstockedTotal > unstocked.length ? (
              <p className="muted">
                Showing {unstocked.length} of {unstockedTotal} printings, newest first.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
      {choosing ? <AddToCartModal onAdd={onAddToCart} onClose={() => setChoosing(null)} printing={choosing} /> : null}
    </section>
  );
}

function DetailImage({ card }: { card: Pick<CatalogCardSummary, "name" | "imageSmall" | "imageNormal"> & { imageLarge?: string | null } }) {
  const src = detailImageUrl(card);
  if (!src) return <div className="detail-image detail-image-placeholder" />;
  const srcSet = [
    card.imageNormal ? `${card.imageNormal} 488w` : null,
    card.imageLarge ? `${card.imageLarge} 672w` : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <img
      alt={`${card.name} card art`}
      className="detail-image"
      decoding="async"
      fetchPriority="high"
      height={680}
      sizes={DETAIL_IMAGE_SIZES}
      src={src}
      srcSet={srcSet || undefined}
      width={488}
    />
  );
}
