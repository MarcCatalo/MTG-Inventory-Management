import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogCardDetail, CatalogCardSummary, CatalogMeta, CatalogPage } from "@mtg-inventory/shared";
import { CustomerCatalogPage } from "./CustomerCatalogPage";

const meta: CatalogMeta = {
  version: 7,
  sets: [{ code: "cmm", name: "Commander Masters", releasedAt: "2023-08-04" }],
  types: ["Artifact", "Creature"],
  formats: ["commander", "modern"],
  rarities: ["common", "uncommon", "rare", "mythic"],
};

const base: Omit<CatalogCardSummary, "scryfallId" | "name"> = {
  setCode: "cmm",
  setName: "Commander Masters",
  collectorNumber: "400",
  rarity: "uncommon",
  imageSmall: "https://cards.scryfall.io/small/x.jpg",
  imageNormal: "https://cards.scryfall.io/normal/x.jpg",
  imageTile: null,
  stockQty: 2,
  fromPricePhp: 150,
  optionCount: 1,
  conditions: ["NM"],
  finishes: ["nonfoil"],
  languages: ["en"],
  soleOption: null,
  printingCount: 1,
  inStockPrintingCount: 1,
};

const solRing: CatalogCardSummary = {
  ...base,
  scryfallId: "sol-id",
  name: "Sol Ring",
  soleOption: { inventoryLotId: 11, condition: "NM", finish: "nonfoil", language: "en", qty: 2, pricePhp: 150 },
};
const goyf: CatalogCardSummary = {
  ...base,
  scryfallId: "goyf-id",
  name: "Tarmogoyf",
  optionCount: 2,
  fromPricePhp: 900,
  languages: ["en", "ja"],
};
const bolt: CatalogCardSummary = {
  ...base,
  scryfallId: "bolt-id",
  name: "Lightning Bolt",
  stockQty: 0,
  fromPricePhp: null,
  optionCount: 0,
  conditions: [],
  finishes: [],
  languages: [],
};

let fetchSpy: ReturnType<typeof vi.fn>;

function pageFor(url: string): CatalogPage {
  const m = /[?&]page=(\d+)/.exec(url);
  const page = m ? Number(m[1]) : 1;
  return { items: [solRing, goyf, bolt], total: 3, page, pageSize: 35, totalPages: page, version: 7 };
}

function catalogUrls(): string[] {
  return fetchSpy.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith("/api/catalog?"));
}

function renderPage() {
  const onViewDetails = vi.fn();
  const onAddToCart = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CustomerCatalogPage onViewDetails={onViewDetails} onAddToCart={onAddToCart} />
    </QueryClientProvider>
  );
  return { onViewDetails, onAddToCart };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/customer");
  fetchSpy = vi.fn(async (url: string) => {
    if (url === "/api/catalog/meta") return new Response(JSON.stringify(meta));
    return new Response(JSON.stringify(pageFor(url)));
  });
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CustomerCatalogPage", () => {
  it("renders tiles from the API page; out-of-stock tiles have no price or button", async () => {
    renderPage();

    const sol = await screen.findByRole("article", { name: "Sol Ring" });
    expect(within(sol).getByText("₱150")).toBeInTheDocument();
    expect(within(sol).getByText("CMM #400")).toBeInTheDocument();
    const goyfTile = screen.getByRole("article", { name: "Tarmogoyf" });
    expect(within(goyfTile).getByText("from ₱900")).toBeInTheDocument();
    expect(within(goyfTile).getByText("2 options")).toBeInTheDocument();
    expect(within(goyfTile).getByText("JP")).toBeInTheDocument();

    const out = screen.getByRole("article", { name: "Lightning Bolt" });
    expect(out).toHaveClass("out");
    expect(within(out).getByText("Out of stock")).toBeInTheDocument();
    expect(out.textContent).not.toContain("₱");
    expect(within(out).queryByRole("button", { name: /add/i })).not.toBeInTheDocument();
    expect(screen.getByText("1–3 of 3")).toBeInTheDocument();
  });

  it("adds a sole-option card directly and asks which condition for a multi-option card", async () => {
    const goyfDetail: CatalogCardDetail = {
      card: { ...goyf, typeLine: null, manaValue: null, colorIdentity: [], legalFormats: [], imageLarge: null, releasedAt: null },
      options: [
        { inventoryLotId: 21, condition: "NM", finish: "nonfoil", language: "en", qty: 1, pricePhp: 1200 },
        { inventoryLotId: 22, condition: "LP", finish: "nonfoil", language: "ja", qty: 4, pricePhp: 900 },
      ],
      otherPrintings: [],
      otherPrintingCount: 0,
      version: 7,
    };
    fetchSpy.mockImplementation(async (url: string) => {
      if (url === "/api/catalog/meta") return new Response(JSON.stringify(meta));
      if (url.startsWith("/api/catalog/cards/goyf-id")) return new Response(JSON.stringify(goyfDetail));
      return new Response(JSON.stringify(pageFor(url)));
    });
    const user = userEvent.setup();
    const { onAddToCart, onViewDetails } = renderPage();

    const sol = await screen.findByRole("article", { name: "Sol Ring" });
    await user.click(within(sol).getByRole("button", { name: "Add Sol Ring" }));
    expect(onAddToCart).toHaveBeenCalledWith(expect.objectContaining({ id: "lot-11", language: "en" }));

    const goyfTile = screen.getByRole("article", { name: "Tarmogoyf" });
    await user.click(within(goyfTile).getByRole("button", { name: "Add Tarmogoyf" }));
    const dialog = await screen.findByRole("dialog", { name: /Tarmogoyf/ });
    expect(await within(dialog).findByText("4 left")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add LP nonfoil JP to cart" }));
    expect(onAddToCart).toHaveBeenLastCalledWith(expect.objectContaining({ id: "lot-22", pricePhp: 900 }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onViewDetails).not.toHaveBeenCalled();
  });

  it("clicking the Blue pip pushes ?colors=U and requests that page", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("article", { name: "Sol Ring" });
    const historyLength = window.history.length;

    await user.click(screen.getByRole("button", { name: "Blue" }));

    expect(window.location.search).toBe("?colors=U");
    expect(window.history.length).toBe(historyLength + 1);
    await waitFor(() => expect(catalogUrls()).toContain("/api/catalog?v=7&colors=U"));
    expect(screen.getByRole("button", { name: "Blue" })).toHaveAttribute("aria-pressed", "true");
  });

  it("debounces search typing into one request after 300 ms", async () => {
    renderPage();
    await screen.findByRole("article", { name: "Sol Ring" });
    const input = screen.getByRole("searchbox", { name: "Search cards" });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(input, { target: { value: "s" } });
    fireEvent.change(input, { target: { value: "so" } });
    fireEvent.change(input, { target: { value: "sol" } });
    act(() => vi.advanceTimersByTime(299));
    expect(catalogUrls().filter((u) => u.includes("q="))).toEqual([]);
    expect(window.location.search).toBe("");

    act(() => vi.advanceTimersByTime(1));
    vi.useRealTimers();
    await waitFor(() => expect(catalogUrls().filter((u) => u.includes("q="))).toEqual(["/api/catalog?v=7&q=sol"]));
    expect(window.location.search).toBe("?q=sol");
  });

  it("changing a filter while on page 3 resets to page 1", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/customer?page=3");
    renderPage();
    await waitFor(() => expect(catalogUrls()).toContain("/api/catalog?v=7&page=3"));
    await screen.findByRole("article", { name: "Sol Ring" });

    await user.click(screen.getByRole("checkbox", { name: "rare" }));

    expect(window.location.search).toBe("?rarity=rare");
    await waitFor(() => expect(catalogUrls()).toContain("/api/catalog?v=7&rarity=rare"));
  });

  it("re-renders the previous query on popstate", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/customer?q=sol");
    renderPage();
    await screen.findByRole("article", { name: "Sol Ring" });

    await user.click(screen.getByRole("button", { name: "Red" }));
    expect(window.location.search).toBe("?q=sol&colors=R");

    act(() => {
      window.history.replaceState(null, "", "/customer?colors=G");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(screen.getByRole("button", { name: "Green" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Red" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("searchbox", { name: "Search cards" })).toHaveValue("");
    await waitFor(() => expect(catalogUrls()).toContain("/api/catalog?v=7&colors=G"));
  });

  it("shows the in-stock hint when 'In stock' is unchecked", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("article", { name: "Sol Ring" });
    expect(screen.queryByText("Price and condition filters apply to in-stock cards.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "In stock" }));

    expect(screen.getByText("Price and condition filters apply to in-stock cards.")).toBeInTheDocument();
    expect(window.location.search).toBe("?inStock=0");
  });

  it("prefetches card detail after the pointer rests 100 ms on a tile", async () => {
    renderPage();
    const sol = await screen.findByRole("article", { name: "Sol Ring" });
    const cardUrls = () => fetchSpy.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith("/api/catalog/cards/"));

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.pointerOver(sol);
    act(() => vi.advanceTimersByTime(99));
    fireEvent.pointerOut(sol);
    act(() => vi.advanceTimersByTime(200));
    expect(cardUrls()).toEqual([]);

    fireEvent.pointerOver(sol);
    act(() => vi.advanceTimersByTime(100));
    expect(cardUrls()).toEqual(["/api/catalog/cards/sol-id?v=7"]);
  });

  it("prefetches a page when the pointer reaches its pager button", async () => {
    window.history.replaceState(null, "", "/customer?page=2");
    renderPage();
    const pageOne = await screen.findByRole("button", { name: "Page 1" });
    expect(catalogUrls()).not.toContain("/api/catalog?v=7");

    fireEvent.pointerEnter(pageOne);
    await waitFor(() => expect(catalogUrls()).toContain("/api/catalog?v=7"));
  });

  it("'Show every printing' switches to per-printing tiles via ?printings=all", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("article", { name: "Sol Ring" });

    await user.click(screen.getByRole("checkbox", { name: "Show every printing" }));
    expect(window.location.search).toBe("?printings=all");
    await waitFor(() => expect(catalogUrls()).toContain("/api/catalog?v=7&printings=all"));
  });

  it("shows a grouped card's printings and opens the card page from Add", async () => {
    const grouped: CatalogCardSummary = {
      ...solRing,
      scryfallId: "sol-group",
      name: "Sol Ring Grouped",
      optionCount: 0,
      soleOption: null,
      printingCount: 4,
      inStockPrintingCount: 3,
      fromPricePhp: 90,
    };
    fetchSpy.mockImplementation(async (url: string) => {
      if (url === "/api/catalog/meta") return new Response(JSON.stringify(meta));
      return new Response(JSON.stringify({ items: [grouped, { ...bolt, printingCount: 5, inStockPrintingCount: 0 }], total: 2, page: 1, pageSize: 35, totalPages: 1, version: 7 }));
    });
    const user = userEvent.setup();
    const { onViewDetails, onAddToCart } = renderPage();

    const tile = await screen.findByRole("article", { name: "Sol Ring Grouped" });
    expect(within(tile).getByText("3 printings in stock")).toBeInTheDocument();
    expect(within(tile).getByText("from ₱90")).toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "Lightning Bolt" })).getByText("Out of stock · 5 printings")).toBeInTheDocument();

    await user.click(within(tile).getByRole("button", { name: "Add Sol Ring Grouped" }));
    expect(onViewDetails).toHaveBeenCalledWith("sol-group");
    expect(onAddToCart).not.toHaveBeenCalled();
  });

  it("closes the phone filter drawer with Escape", async () => {
    const user = userEvent.setup();
    renderPage();
    const toggle = await screen.findByRole("button", { name: "Filters" });

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("shows an error when catalog meta fails to load", async () => {
    fetchSpy.mockImplementation(async () => new Response(JSON.stringify({ error: "down" }), { status: 500 }));
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("The catalog could not be loaded.");
    expect(screen.getByRole("searchbox", { name: "Search cards" })).toBeInTheDocument();
  });
});
