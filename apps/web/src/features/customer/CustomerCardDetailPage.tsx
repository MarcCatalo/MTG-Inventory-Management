import { ArrowLeft, ShoppingCart } from "lucide-react";
import type { CartItem } from "./cart";
import { formatPhp, languageBadge, toCartItem } from "./cart";
import { useCatalogCard } from "./useCatalog";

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
    return <section aria-busy="true" className="panel empty-state page-motion" />;
  }

  const { card, options, otherPrintings } = query.data;
  const inStock = options.length > 0;
  const image = card.imageLarge ?? card.imageNormal ?? card.imageSmall;

  return (
    <section className="detail-layout page-motion">
      <div className="detail-image-rail">
        {image ? <img className="detail-image" src={image} alt={`${card.name} card art`} /> : null}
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
        {inStock ? (
          <>
            <h2>Available options</h2>
            <ul className="option-list">
              {options.map((option) => {
                const badge = languageBadge(option.language);
                return (
                  <li className="option stock-option" key={option.inventoryLotId}>
                    <div>
                      <strong>{option.condition} · {option.finish}</strong>
                      <span>{option.qty} available</span>
                    </div>
                    {badge ? <span className="lang-badge">{badge}</span> : null}
                    <strong>{formatPhp(option.pricePhp)}</strong>
                    <button
                      className="button"
                      aria-label={`Add ${option.condition} ${option.finish}${badge ? ` ${badge}` : ""} to cart`}
                      onClick={() => onAddToCart(toCartItem(card, option))}
                      type="button"
                    >
                      <ShoppingCart size={16} />
                      Add
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
        {otherPrintings.length > 0 ? (
          <>
            <h2>Other printings</h2>
            <div className="option-list">
              {otherPrintings.map((printing) => (
                <button className="option" key={printing.scryfallId} onClick={() => onViewDetails(printing.scryfallId)} type="button">
                  {printing.setCode.toUpperCase()} #{printing.collectorNumber}
                  {printing.fromPricePhp !== null ? ` - from ${formatPhp(printing.fromPricePhp)}` : ""}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
