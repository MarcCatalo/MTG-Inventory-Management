import { ShoppingCart, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import type { CatalogCardSummary } from "@mtg-inventory/shared";
import type { CartItem } from "./cart";
import { formatPhp, languageBadge, toCartItem } from "./cart";
import { tileImageSrc } from "./catalogImages";
import { useCatalogCard } from "./useCatalog";

type AddToCartModalProps = {
  /** The printing being bought; its conditions load from the card detail endpoint. */
  printing: CatalogCardSummary;
  onAdd: (item: Omit<CartItem, "quantity">) => void;
  onClose: () => void;
};

/** Pick a condition/finish of one printing, see its price and how many are left, and add it. */
export function AddToCartModal({ printing, onAdd, onClose }: AddToCartModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const query = useCatalogCard(printing.scryfallId);
  // Only trust lots that belong to this printing (never a previous printing's cached rows).
  const detail = query.data?.card.scryfallId === printing.scryfallId ? query.data : undefined;

  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Focus the dialog once on open, and close on Escape (callers pass a new onClose each render).
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus({ preventScroll: true });
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  const src = tileImageSrc(printing);

  // Portal to <body>: the page's entry animation uses a transform, which would trap a fixed overlay.
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <section
        aria-labelledby={titleId}
        aria-modal="true"
        className="modal add-to-cart-modal"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="add-to-cart-header">
          <div>
            <p className="eyebrow">{printing.setName}</p>
            <h2 id={titleId}>
              {printing.name} — {printing.setCode.toUpperCase()} #{printing.collectorNumber}
            </h2>
          </div>
          <button aria-label="Close" className="icon-button" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </header>
        <div className="add-to-cart-body">
          {src ? <img alt="" className="add-to-cart-image" decoding="async" src={src} /> : null}
          {query.isError ? (
            <p className="muted">These options could not be loaded. Please try again.</p>
          ) : !detail ? (
            <p aria-busy="true" className="muted">Loading conditions and prices…</p>
          ) : detail.options.length === 0 ? (
            <p className="muted">This printing just sold out.</p>
          ) : (
            <ul aria-label="Conditions in stock" className="option-list">
              {detail.options.map((option) => {
                const badge = languageBadge(option.language);
                return (
                  <li className="option stock-option" key={option.inventoryLotId}>
                    <div>
                      <strong>{option.condition} · {option.finish}</strong>
                      <span>{option.qty} left</span>
                    </div>
                    {badge ? <span className="lang-badge">{badge}</span> : null}
                    <strong>{formatPhp(option.pricePhp)}</strong>
                    <button
                      aria-label={`Add ${option.condition} ${option.finish}${badge ? ` ${badge}` : ""} to cart`}
                      className="button"
                      onClick={() => {
                        onAdd(toCartItem(detail.card, option));
                        onClose();
                      }}
                      type="button"
                    >
                      <ShoppingCart size={16} />
                      Add
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="drawer-actions add-to-cart-actions">
          <button className="button" onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
