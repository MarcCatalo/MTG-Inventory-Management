// Temporary: helpers for the pre-catalog-API detail/cart pages. Task 11 deletes this module.
import type { CustomerCatalogItem } from "./catalog";
import type { CartItem } from "./cart";

export function formatPhp(value: number): string {
  return `PHP ${value.toLocaleString("en-US")}`;
}

export function formatCatalogPrice(card: CustomerCatalogItem): string {
  return card.stock > 0 ? formatPhp(card.pricePhp) : "Price unavailable";
}

export function legacyToCartItem(card: CustomerCatalogItem): Omit<CartItem, "quantity"> {
  const option = card.availableOptions?.[0];

  return {
    id: option ? `${card.id}-lot-${option.inventoryLotId}` : card.id,
    name: card.name,
    setLabel: option?.setLabel ?? `${card.setCode} #${card.collectorNumber}`,
    printing: option?.printing ?? card.printing,
    condition: option?.condition ?? card.condition,
    language: "en",
    pricePhp: option?.pricePhp ?? card.pricePhp,
    stock: option?.stock ?? card.stock,
    imageUrl: card.imageUrl
  };
}
