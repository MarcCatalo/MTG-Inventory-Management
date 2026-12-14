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

function serve(body: CatalogCardDetail) {
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/catalog/meta") {
      return Promise.resolve(new Response(JSON.stringify({ version: 1, sets: [], types: [], formats: [], rarities: [] })));
    }
    if (url.startsWith("/api/catalog/cards/sol-id")) return Promise.resolve(new Response(JSON.stringify(body)));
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

  it("lists every option with a JP badge for ja and adds that lot to the cart", async () => {
    const user = userEvent.setup();
    const props = renderPage();

    const rows = await screen.findAllByRole("listitem");
    const ja = rows.find((row) => within(row).queryByText("JP"));
    expect(ja).toBeDefined();
    expect(within(ja!).getByText("₱1,000")).toBeInTheDocument();
    expect(within(rows.find((row) => !within(row).queryByText("JP"))!).queryByText("JP")).not.toBeInTheDocument();

    await user.click(within(ja!).getByRole("button", { name: /Add/ }));
    expect(props.onAddToCart).toHaveBeenCalledWith(expect.objectContaining({ id: "lot-7", language: "ja", pricePhp: 1000 }));
  });

  it("shows card info without price or Add when out of stock", async () => {
    serve({ ...detail, card: { ...detail.card, stockQty: 0, fromPricePhp: null, optionCount: 0 }, options: [], otherPrintings: [] });
    renderPage();

    expect(await screen.findByRole("heading", { name: "Sol Ring" })).toBeInTheDocument();
    expect(screen.getByText("Out of stock")).toBeInTheDocument();
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
  });

  it("links to other in-stock printings", async () => {
    const user = userEvent.setup();
    const props = renderPage();

    await user.click(await screen.findByRole("button", { name: /c21/i }));
    expect(props.onViewDetails).toHaveBeenCalledWith("other-id");
  });

  it("lists out-of-stock printings too, with the total and a note when the list is capped", async () => {
    serve({
      ...detail,
      otherPrintings: [
        ...detail.otherPrintings,
        { ...summary, scryfallId: "sld-id", setCode: "sld", setName: "Secret Lair", collectorNumber: "9", stockQty: 0, fromPricePhp: null },
      ],
      otherPrintingCount: 140,
    });
    renderPage();

    const list = await screen.findByRole("list", { name: "Other printings" });
    expect(within(list).getByRole("button", { name: /Secret Lair.*Out of stock/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Other printings (140)" })).toBeInTheDocument();
    expect(screen.getByText(/Showing 2 of 140 printings/)).toBeInTheDocument();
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
