import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogCardSummary } from "@mtg-inventory/shared";
import { App } from "./App";
import type { AdminSession } from "./auth";
import { queryClient } from "./queryClient";

const auth = vi.hoisted(() => ({
  session: { status: "signedIn", email: "owner@example.com" } as AdminSession,
  signIn: vi.fn(async () => null as string | null),
  signOut: vi.fn(async () => undefined),
}));

vi.mock("./auth", () => ({
  useAdminSession: () => auth.session,
  signIn: auth.signIn,
  signOut: auth.signOut,
  getAccessToken: async () => null,
}));

const solRing: CatalogCardSummary = {
  scryfallId: "sol-id",
  name: "Sol Ring",
  setCode: "cmm",
  setName: "Commander Masters",
  collectorNumber: "400",
  rarity: "uncommon",
  imageSmall: null,
  imageNormal: null,
  imageTile: null,
  stockQty: 2,
  fromPricePhp: 150,
  optionCount: 1,
  conditions: ["NM"],
  finishes: ["nonfoil"],
  languages: ["en"],
  soleOption: { inventoryLotId: 11, condition: "NM", finish: "nonfoil", language: "en", qty: 2, pricePhp: 150 },
  printingCount: 1,
  inStockPrintingCount: 1,
};

// Serve the public catalog API; everything else behaves as before (unreachable in jsdom).
const realFetch = globalThis.fetch;
beforeEach(() => {
  queryClient.clear();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/catalog/meta") {
      return Promise.resolve(new Response(JSON.stringify({ version: 1, sets: [], types: [], formats: [], rarities: [] })));
    }
    if (url.startsWith("/api/catalog/cards/sol-id")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            card: { ...solRing, typeLine: "Artifact", manaValue: 1, colorIdentity: [], legalFormats: [], imageLarge: null, releasedAt: null },
            options: [
              { inventoryLotId: 11, condition: "NM", finish: "nonfoil", language: "en", qty: 2, pricePhp: 150 },
              { inventoryLotId: 12, condition: "LP", finish: "foil", language: "ja", qty: 1, pricePhp: 900 },
            ],
            otherPrintings: [],
            version: 1,
          })
        )
      );
    }
    if (url.startsWith("/api/catalog?")) {
      return Promise.resolve(
        new Response(JSON.stringify({ items: [solRing], total: 1, page: 1, pageSize: 60, totalPages: 1, version: 1 }))
      );
    }
    return realFetch(input, init);
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("App shell", () => {
  beforeEach(() => {
    window.history.pushState(null, "", "/");
    auth.session = { status: "signedIn", email: "owner@example.com" };
  });

  it("renders the core navigation from the approved PRD", () => {
    render(<App />);

    expect(screen.getByRole("button", { name: "Inventory" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sales Log" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import Review" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
  });

  it("keeps customer pages out of the admin navigation", () => {
    render(<App />);

    expect(screen.queryByRole("button", { name: "Customer Catalog" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Customer Cart" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Customer side" })).toBeInTheDocument();
  });

  it("renders the customer portal separately from /customer", () => {
    window.history.pushState(null, "", "/customer");

    render(<App />);

    expect(screen.getByRole("heading", { name: "Mana Hub" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Catalog" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cart" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Inventory" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Admin side" })).toBeInTheDocument();
  });

  it("confirms customer add to cart and returns to catalog browsing", async () => {
    const user = userEvent.setup();
    window.history.pushState(null, "", "/customer");

    render(<App />);

    const tile = await screen.findByRole("article", { name: "Sol Ring" });
    await user.click(within(tile).getByRole("button", { name: "Sol Ring" }));
    expect(window.location.pathname).toBe("/customer/cards/sol-id");
    expect(await screen.findByRole("heading", { name: "Card Details" })).toBeInTheDocument();
    const available = await screen.findByRole("list", { name: "Available options" });
    await user.click(within(available).getAllByRole("button")[0]!);
    await user.click(await screen.findByRole("button", { name: /Add LP foil JP to cart/ }));

    expect(screen.getByRole("dialog", { name: "Successfully added to cart" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue browsing" }));

    expect(screen.queryByRole("dialog", { name: "Successfully added to cart" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mana Hub" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/customer");
  });

  it("restores the catalog URL when going back from a detail opened from it", async () => {
    const user = userEvent.setup();
    window.history.pushState(null, "", "/customer?inStock=1");

    render(<App />);

    const tile = await screen.findByRole("article", { name: "Sol Ring" });
    await user.click(within(tile).getByRole("button", { name: "Sol Ring" }));
    await user.click(await screen.findByRole("button", { name: "Back to catalog" }));

    expect(await screen.findByRole("article", { name: "Sol Ring" })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/customer?inStock=1");
  });

  it("toggles dark mode from the settings view", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("switch", { name: "Dark mode" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("shows the inventory summary metrics and primary table actions", () => {
    render(<App />);

    expect(screen.getByText("Active Lots")).toBeInTheDocument();
    expect(screen.getByText("Total Copies")).toBeInTheDocument();
    expect(screen.getByText("Bought Cost")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Card" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh Prices" })).toBeInTheDocument();
  });
});

describe("admin sign-in", () => {
  beforeEach(() => {
    window.history.pushState(null, "", "/");
    auth.session = { status: "signedOut" };
    auth.signIn.mockClear();
    auth.signOut.mockClear();
  });

  it("shows the login screen instead of admin pages when signed out", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Inventory" })).not.toBeInTheDocument();
    expect(screen.queryByText("Active Lots")).not.toBeInTheDocument();
  });

  it("submits email and password to Supabase and shows errors", async () => {
    const user = userEvent.setup();
    auth.signIn.mockResolvedValueOnce("Invalid login credentials");
    render(<App />);

    await user.type(screen.getByLabelText("Email"), " owner@example.com ");
    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(auth.signIn).toHaveBeenCalledWith("owner@example.com", "hunter2");
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid login credentials");
  });

  it("keeps the customer storefront public", () => {
    window.history.pushState(null, "", "/customer");
    render(<App />);

    expect(screen.getByRole("heading", { name: "Mana Hub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
  });

  it("lets a signed-in admin sign out", async () => {
    const user = userEvent.setup();
    auth.session = { status: "signedIn", email: "owner@example.com" };
    render(<App />);

    expect(screen.getByText("owner@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});
