import { describe, expect, it } from "vitest";
import type { CatalogCardSummary, CatalogLotOption } from "@mtg-inventory/shared";
import {
  addCartItem,
  languageBadge,
  getCartTotal,
  removeCartItem,
  toCartItem,
  updateCartQuantity,
  type CartItem
} from "./cart";

const bolt: Omit<CartItem, "quantity"> = {
  id: "bolt-2xm-nm-nonfoil",
  name: "Lightning Bolt",
  setLabel: "2XM #129",
  printing: "nonfoil",
  condition: "NM",
  language: "en",
  pricePhp: 120,
  stock: 4,
  imageUrl: "https://cards.scryfall.io/normal/front/bolt.jpg"
};

describe("cart helpers", () => {
  it("adds a new item with requested quantity", () => {
    const cart = addCartItem([], bolt, 2);

    expect(cart).toEqual([{ ...bolt, quantity: 2 }]);
  });

  it("merges duplicate additions and clamps quantity to available stock", () => {
    const firstCart = addCartItem([], bolt, 3);
    const cart = addCartItem(firstCart, bolt, 3);

    expect(cart).toEqual([{ ...bolt, quantity: 4 }]);
  });

  it("updates quantity within stock limits", () => {
    const cart = updateCartQuantity([{ ...bolt, quantity: 1 }], bolt.id, 9);

    expect(cart[0]?.quantity).toBe(4);
  });

  it("removes items and totals line prices", () => {
    const cart = addCartItem([{ ...bolt, quantity: 2 }], {
      id: "atraxa-one-mp-nonfoil",
      name: "Atraxa, Grand Unifier",
      setLabel: "ONE #196",
      printing: "nonfoil",
      condition: "MP",
      language: "en",
      pricePhp: 910,
      stock: 2,
      imageUrl: "https://cards.scryfall.io/normal/front/atraxa.jpg"
    });

    expect(getCartTotal(cart)).toBe(1150);
    expect(removeCartItem(cart, bolt.id)).toHaveLength(1);
  });
});

describe("language-aware cart lines", () => {
  it("keeps the same card in different languages as separate lines", () => {
    const base = { name: "Sol Ring", setLabel: "cmm #400", printing: "nonfoil", condition: "NM", pricePhp: 150, stock: 2, imageUrl: "" };
    const cart = addCartItem(addCartItem([], { ...base, id: "lot-7", language: "ja" }), { ...base, id: "lot-8", language: "en" });

    expect(cart.map((line) => [line.id, line.language])).toEqual([["lot-7", "ja"], ["lot-8", "en"]]);
  });
});

describe("toCartItem", () => {
  const option: CatalogLotOption = {
    inventoryLotId: 42,
    condition: "LP",
    finish: "foil",
    language: "ja",
    qty: 3,
    pricePhp: 250
  };
  const card: CatalogCardSummary = {
    scryfallId: "abc",
    name: "Sol Ring",
    setCode: "cmm",
    setName: "Commander Masters",
    collectorNumber: "400",
    rarity: "uncommon",
    imageSmall: "https://cards.scryfall.io/small/sol.jpg",
    imageNormal: "https://cards.scryfall.io/normal/sol.jpg",
    imageTile: null,
    stockQty: 3,
    fromPricePhp: 250,
    optionCount: 1,
    conditions: ["LP"],
    finishes: ["foil"],
    languages: ["ja"],
    soleOption: option,
    printingCount: 1,
    inStockPrintingCount: 1
  };

  it("builds a lot-keyed cart item from a catalog card and option", () => {
    expect(toCartItem(card, option)).toEqual({
      id: "lot-42",
      name: "Sol Ring",
      setLabel: "cmm #400",
      printing: "foil",
      condition: "LP",
      language: "ja",
      pricePhp: 250,
      stock: 3,
      imageUrl: "https://cards.scryfall.io/normal/sol.jpg"
    });
  });

  it("falls back to an empty image url", () => {
    expect(toCartItem({ ...card, imageNormal: null }, option).imageUrl).toBe("");
  });
});

describe("languageBadge", () => {
  it("hides English, maps Japanese to JP, and upper-cases other languages", () => {
    expect(languageBadge("en")).toBeNull();
    expect(languageBadge("ja")).toBe("JP");
    expect(languageBadge("de")).toBe("DE");
  });
});
