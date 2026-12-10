import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CustomerCartPage } from "./CustomerCartPage";
import type { CartItem } from "./cart";

const line: CartItem = {
  id: "lot-7",
  name: "Sol Ring",
  setLabel: "cmm #400",
  printing: "foil",
  condition: "LP",
  language: "ja",
  pricePhp: 1000,
  stock: 3,
  imageUrl: "",
  quantity: 2
};

describe("CustomerCartPage", () => {
  it("shows a JP badge for non-English lines only, with peso prices", () => {
    render(
      <CustomerCartPage
        cart={[line, { ...line, id: "lot-8", language: "en" }]}
        onQuantityChange={vi.fn()}
        onRemove={vi.fn()}
      />
    );

    expect(screen.getAllByText("JP")).toHaveLength(1);
    expect(screen.getAllByText("₱2,000").length).toBeGreaterThan(0);
  });
});
