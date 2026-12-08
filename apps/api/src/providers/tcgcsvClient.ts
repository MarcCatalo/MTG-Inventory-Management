/**
 * TCGCSV (https://tcgcsv.com) republishes TCGplayer's catalog and prices once a
 * day (~20:00 UTC). Etiquette from its docs: send a descriptive User-Agent,
 * keep to roughly 10 requests per second, call it from the server only, and
 * only fetch what you need.
 */

const TCGCSV_BASE_URL = "https://tcgcsv.com";
const MTG_CATEGORY_ID = 1;
const USER_AGENT = "MTGInventoryManager/0.2 (private inventory tool)";
const MIN_REQUEST_GAP_MS = 110;

export interface TcgGroup {
  groupId: number;
  name: string;
  abbreviation: string | null;
}

export interface TcgProduct {
  productId: number;
  name: string;
  groupId: number;
  url: string;
  extendedData: Array<{ name: string; value: string }>;
}

export interface TcgPrice {
  productId: number;
  subTypeName: string;
  lowPrice: number | null;
  midPrice: number | null;
  highPrice: number | null;
  marketPrice: number | null;
}

/** What the pricing code needs from TCGCSV; tests swap in a fixture-backed fake. */
export interface TcgcsvSource {
  getLastUpdated(): Promise<string>;
  getGroups(): Promise<TcgGroup[]>;
  getProducts(groupId: number): Promise<TcgProduct[]>;
  getPrices(groupId: number): Promise<TcgPrice[]>;
}

interface Envelope<T> {
  success: boolean;
  errors: string[];
  results: T[];
}

export class TcgcsvClient implements TcgcsvSource {
  private lastRequestAt = 0;

  async getLastUpdated(): Promise<string> {
    return (await this.requestText("/last-updated.txt")).trim();
  }

  async getGroups(): Promise<TcgGroup[]> {
    const groups = await this.requestResults<TcgGroup>(
      `/tcgplayer/${MTG_CATEGORY_ID}/groups`,
    );
    return groups.map((group) => ({
      groupId: group.groupId,
      name: group.name,
      abbreviation: group.abbreviation ?? null,
    }));
  }

  async getProducts(groupId: number): Promise<TcgProduct[]> {
    const products = await this.requestResults<TcgProduct>(
      `/tcgplayer/${MTG_CATEGORY_ID}/${groupId}/products`,
    );
    return products.map((product) => ({
      productId: product.productId,
      name: product.name,
      groupId: product.groupId,
      url: product.url,
      extendedData: (product.extendedData ?? []).filter(
        (entry) => entry.name === "Number" || entry.name === "Rarity",
      ),
    }));
  }

  async getPrices(groupId: number): Promise<TcgPrice[]> {
    const prices = await this.requestResults<TcgPrice>(
      `/tcgplayer/${MTG_CATEGORY_ID}/${groupId}/prices`,
    );
    return prices.map((price) => ({
      productId: price.productId,
      subTypeName: price.subTypeName,
      lowPrice: price.lowPrice ?? null,
      midPrice: price.midPrice ?? null,
      highPrice: price.highPrice ?? null,
      marketPrice: price.marketPrice ?? null,
    }));
  }

  private async requestResults<T>(path: string): Promise<T[]> {
    const body = JSON.parse(await this.requestText(path)) as Envelope<T>;
    if (!body.success) {
      throw new Error(`TCGCSV ${path} failed: ${body.errors.join("; ") || "unknown error"}`);
    }
    return body.results;
  }

  private async requestText(path: string): Promise<string> {
    const wait = this.lastRequestAt + MIN_REQUEST_GAP_MS - Date.now();
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    this.lastRequestAt = Date.now();

    const response = await fetch(`${TCGCSV_BASE_URL}${path}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json, text/plain" },
    });
    if (!response.ok) {
      throw new Error(`TCGCSV request ${path} failed with ${response.status}`);
    }
    return response.text();
  }
}

/**
 * Memoizes groups, products and prices for the length of one refresh so each
 * set is fetched at most once, however many lots come from it.
 */
export class TcgcsvSession {
  private groups: Promise<TcgGroup[]> | null = null;
  private readonly products = new Map<number, Promise<TcgProduct[]>>();
  private readonly prices = new Map<number, Promise<TcgPrice[]>>();

  constructor(private readonly source: TcgcsvSource) {}

  getGroups(): Promise<TcgGroup[]> {
    this.groups ??= this.source.getGroups();
    return this.groups;
  }

  getProducts(groupId: number): Promise<TcgProduct[]> {
    return memo(this.products, groupId, () => this.source.getProducts(groupId));
  }

  getPrices(groupId: number): Promise<TcgPrice[]> {
    return memo(this.prices, groupId, () => this.source.getPrices(groupId));
  }
}

function memo<T>(cache: Map<number, Promise<T>>, key: number, load: () => Promise<T>) {
  let value = cache.get(key);
  if (!value) {
    value = load();
    cache.set(key, value);
  }
  return value;
}

export function productNumber(product: TcgProduct): string | null {
  return product.extendedData.find((entry) => entry.name === "Number")?.value ?? null;
}
