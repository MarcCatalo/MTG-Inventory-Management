import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type {
  TcgGroup,
  TcgPrice,
  TcgProduct,
  TcgcsvSource,
} from "../providers/tcgcsvClient";
import type { TcgplayerIdLookup } from "../services/tcgplayerMatcher";

interface Fixture {
  lastUpdated: string;
  groups: TcgGroup[];
  products: Record<string, TcgProduct[]>;
  prices: Record<string, TcgPrice[]>;
}

/** Real TCGCSV data (MH2 Profane Tutor prints, a few The List reprints). */
const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL("./fixtures/tcgcsv.json", import.meta.url)), "utf8"),
) as Fixture;

/** TCGCSV backed by the fixture; counts requests so tests can check caching. */
export class FakeTcgcsv implements TcgcsvSource {
  lastUpdated = fixture.lastUpdated;
  requests: string[] = [];
  private readonly prices = structuredClone(fixture.prices);

  async getLastUpdated() {
    this.requests.push("last-updated");
    return this.lastUpdated;
  }

  async getGroups() {
    this.requests.push("groups");
    return fixture.groups;
  }

  async getProducts(groupId: number) {
    this.requests.push(`products:${groupId}`);
    return fixture.products[String(groupId)] ?? [];
  }

  async getPrices(groupId: number) {
    this.requests.push(`prices:${groupId}`);
    return this.prices[String(groupId)] ?? [];
  }

  /** Simulates the next day's TCGCSV update moving one price. */
  setMidPrice(productId: number, subTypeName: string, midPrice: number) {
    for (const rows of Object.values(this.prices)) {
      for (const row of rows) {
        if (row.productId === productId && row.subTypeName === subTypeName) {
          row.midPrice = midPrice;
        }
      }
    }
  }
}

/** Scryfall stand-in: returns TCGplayer ids for known Scryfall ids. */
export class FakeIdLookup implements TcgplayerIdLookup {
  constructor(
    private readonly ids: Record<
      string,
      { tcgplayerId: number | null; tcgplayerEtchedId: number | null }
    > = {},
  ) {}

  async getCardById(scryfallId: string) {
    const ids = this.ids[scryfallId];
    if (!ids) {
      throw new Error(`Unknown Scryfall card ${scryfallId}`);
    }
    return ids;
  }
}
