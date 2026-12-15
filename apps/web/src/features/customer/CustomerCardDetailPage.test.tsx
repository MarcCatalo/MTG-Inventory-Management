import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogCardDetail, CatalogCardSummary } from "@mtg-inventory/shared";
import { CustomerCardDetailPage } from "./CustomerCardDetailPage";

const summary: CatalogCardSummary = {
  scryfallId: "sol-id",
  name: "Sol Ring",
  setCode: "cmm",
  setName: "Commander Masters",
  collectorNumber: "400",
  rarity: "uncommon",
  imageSmall: null,
  imageNormal: "https://cards.scryfall.io/normal/sol.jpg",
  imageTile: null,
  stockQty: 5,
  fromPricePhp: 150,
  optionCount: 2,
  conditions: ["NM"],
  finishes: ["nonfoil"],
  languages: ["en", "ja"],
  soleOption: null,
  printingCount: 1,
  inStockPrintingCount: 1,
};

const detail: CatalogCardDetail = {
  card: {
    ...summary,
    typeLine: "Artifact",
    manaValue: 1,
    colorIdentity: [],
    legalFormats: ["commander"],
    imageLarge: null,
    releasedAt: "2023-08-04",
  },
  options: [
    { inventoryLotId: 8, condition: "NM", finish: "nonfoil", language: "en", qty: 2, pricePhp: 150 },
    { inventoryLotId: 7, condition: "LP", finish: "foil", language: "ja", qty: 3, pricePhp: 1000 },
  ],
  otherPrintings: [{ ...summary, scryfallId: "other-id", setCode: "c21", setName: "Commander 2021", collectorNumber: "263" }],
  otherPrintingCount: 1,
  version: 1,
};

const otherDetail: CatalogCardDetail = {
  ...detail,
  card: { ...detail.card, ...detail.otherPrintings[0]! },
  options: [{ inventoryLotId: 30, condition: "MP", finish: "nonfoil", language: "en", qty: 1, pricePhp: 90 }],
  otherPrintings: [],
  otherPrintingCount: 0,
};

function serve(body: CatalogCardDetail, others: Record<string, CatalogCardDetail> = { "other-id": otherDetail }) {
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/catalog/meta") {
      return Promise.resolve(new Response(JSON.stringify({ version: 1, sets: [], types: [], formats: [], rarities: [] })));
    }
    if (url.startsWith("/api/catalog/cards/sol-id")) return Promise.resolve(new Response(JSON.stringify(body)));
    const other = Object.entries(others).find(([id]) => url.startsWith(`/api/catalog/cards/${id}`));
    if (other) return Promise.resolve(new Response(JSON.stringify(other[1])));
    return Promise.resolve(new Response(JSON.stringify({ error: "not found" }), { status: 404 }));
  });
}

function renderPage(scryfallId = "sol-id") {
  const props = { onAddToCart: vi.fn(), onBackToCatalog: vi.fn(), onViewDetails: vi.fn() };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CustomerCardDetailPage scryfallId={scryfallId} {...props} />
    </QueryClientProvider>
  );
  return props;
}

describe("CustomerCardDetailPage", () => {
  beforeEach(() => serve(detail));
  afterEach(() => vi.unstubAllGlobals());

  it("shows in-stock printings as tiles and adds the chosen condition from the dialog", async () => {
    const user = userEvent.setup();
    const props = renderPage();

    const available = await screen.findByRole("list", { name: "Available options" });
    const tiles = within(available).getAllByRole("button");
    expect(tiles.map((tile) => tile.getAttribute("aria-label"))).toEqual([
      "Commander Masters CMM #400, from ₱150, 5 in stock",
      "Commander 2021 C21 #263, from ₱150, 5 in stock",
    ]);

    await user.click(tiles[0]!);
    const dialog = screen.getByRole("dialog", { name: /Sol Ring/ });
    const ja = within(dialog).getAllByRole("listitem").find((row) => within(row).queryByText("JP"));
    expect(within(ja!).getByText("₱1,000")).toBeInTheDocument();
    expect(within(ja!).getByText("3 left")).toBeInTheDocument();
    expect(within(dialog).getByText("2 left")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Add LP foil JP to cart" }));
    expect(props.onAddToCart).toHaveBeenCalledWith(expect.objectContaining({ id: "lot-7", language: "ja", pricePhp: 1000 }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("loads another in-stock printing's conditions into the dialog, and Cancel closes it", async () => {
    const user = userEvent.setup();
    const props = renderPage();

    await user.click(await screen.findByRole("button", { name: /^Commander 2021 C21/ }));
    const dialog = screen.getByRole("dialog", { name: /C21 #263/ });
    expect(await within(dialog).findByText("₱90")).toBeInTheDocument();
    expect(within(dialog).queryByText("₱1,000")).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(props.onAddToCart).not.toHaveBeenCalled();
    expect(props.onViewDetails).not.toHaveBeenCalled();
  });

  it("closes the dialog with Escape", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /^Commander Masters CMM/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows card info without price or Add when out of stock", async () => {
    serve({ ...detail, card: { ...detail.card, stockQty: 0, fromPricePhp: null, optionCount: 0 }, options: [], otherPrintings: [] });
    renderPage();

    expect(await screen.findByRole("heading", { name: "Sol Ring" })).toBeInTheDocument();
    expect(screen.getByText("Out of stock")).toBeInTheDocument();
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
  });

  it("shows out-of-stock printings as dimmed tiles that open their own page, with the total", async () => {
    serve({
      ...detail,
      otherPrintings: [
        ...detail.otherPrintings,
        { ...summary, scryfallId: "sld-id", setCode: "sld", setName: "Secret Lair", collectorNumber: "9", stockQty: 0, fromPricePhp: null },
      ],
      otherPrintingCount: 140,
    });
    const user = userEvent.setup();
    const props = renderPage();

    const list = await screen.findByRole("list", { name: "Other printings" });
    const sld = within(list).getByRole("button", { name: "Secret Lair SLD #9, out of stock" });
    expect(sld).toHaveClass("out");
    expect(screen.getByRole("heading", { name: "Other printings (139)" })).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 139 printings/)).toBeInTheDocument();

    await user.click(sld);
    expect(props.onViewDetails).toHaveBeenCalledWith("sld-id");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows not-found when the card cannot be loaded", async () => {
    const props = renderPage("missing-id");

    expect(await screen.findByText("Card not found")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Back to catalog" }));
    expect(props.onBackToCatalog).toHaveBeenCalled();
  });
});

describe("CustomerCardDetailPage before its detail arrives", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("draws the card from the already-loaded catalog page while options load", async () => {
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      if (String(input) === "/api/catalog/meta") {
        return Promise.resolve(new Response(JSON.stringify({ version: 1, sets: [], types: [], formats: [], rarities: [] })));
      }
      return new Promise<Response>(() => {}); // detail never arrives in this test
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["catalog", "page", 1, ""], {
      items: [summary],
      total: 1,
      page: 1,
      pageSize: 35,
      totalPages: 1,
      version: 1,
    });
    render(
      <QueryClientProvider client={client}>
        <CustomerCardDetailPage scryfallId="sol-id" onAddToCart={vi.fn()} onBackToCatalog={vi.fn()} onViewDetails={vi.fn()} />
      </QueryClientProvider>
    );

    expect(screen.getByRole("heading", { name: "Sol Ring" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Sol Ring card art" })).toHaveAttribute("src", summary.imageNormal);
    expect(screen.getByText("Loading options and prices…")).toBeInTheDocument();
  });
});
