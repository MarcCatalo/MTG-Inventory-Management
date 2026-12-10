import { describe, expect, it } from "vitest";
import { catalogQuerySchema, type CatalogQuery } from "@mtg-inventory/shared";
import { catalogListUrl, parseCatalogSearch, serializeCatalogQuery } from "./catalogUrlState";

const defaults = (): CatalogQuery => catalogQuerySchema.parse({});

describe("serializeCatalogQuery", () => {
  it("serializes all-default queries to an empty string", () => {
    expect(serializeCatalogQuery(defaults())).toBe("");
  });

  it("serializes identical queries identically regardless of list order", () => {
    const a = serializeCatalogQuery({ ...defaults(), colors: ["B", "U"] });
    const b = serializeCatalogQuery({ ...defaults(), colors: ["U", "B"] });
    expect(a).toBe(b);
    expect(a).toBe("colors=B,U");
  });

  it("omits defaults, uses fixed key order and 1/0 booleans", () => {
    const query: CatalogQuery = {
      ...defaults(),
      pageSize: 30,
      page: 3,
      sort: "price-asc",
      inStock: false,
      maxPrice: 50,
      minPrice: 5,
      set: ["lea", "2xm"],
      rarity: ["rare"],
      multicolor: true,
      colorless: false,
      colorMode: "exactly",
      colors: ["U"],
      q: "bolt & co",
    };
    expect(serializeCatalogQuery(query)).toBe(
      "q=bolt%20%26%20co&colors=U&colorMode=exactly&colorless=0&multicolor=1&rarity=rare&set=2xm,lea&minPrice=5&maxPrice=50&inStock=0&sort=price-asc&page=3&pageSize=30"
    );
  });

  it("omits inStock when true and empty lists/strings", () => {
    expect(serializeCatalogQuery({ ...defaults(), q: "", colors: [], inStock: true })).toBe("");
  });
});

describe("parseCatalogSearch", () => {
  it("round-trips a full query to a stable string", () => {
    const s =
      "q=bolt&colors=B,U&colorMode=atmost&multicolor=1&rarity=rare,uncommon&finish=foil&condition=NM&format=modern&set=lea&type=Instant&minPrice=1&maxPrice=20&inStock=0&sort=name-desc&page=2&pageSize=30";
    const once = serializeCatalogQuery(parseCatalogSearch(s));
    expect(serializeCatalogQuery(parseCatalogSearch(once))).toBe(once);
    expect(parseCatalogSearch(once)).toEqual(parseCatalogSearch(s));
  });

  it("accepts a leading question mark", () => {
    expect(parseCatalogSearch("?colors=U").colors).toEqual(["U"]);
    expect(parseCatalogSearch("colors=U").colors).toEqual(["U"]);
  });

  it("falls back to defaults for invalid fields while keeping valid ones", () => {
    const q = parseCatalogSearch("?page=abc&colors=U");
    expect(q.page).toBe(1);
    expect(q.colors).toEqual(["U"]);
  });

  it("returns defaults for empty or fully invalid input", () => {
    expect(parseCatalogSearch("")).toEqual(defaults());
    expect(parseCatalogSearch("?sort=bogus&pageSize=9999&colors=X")).toEqual(defaults());
  });
});

describe("catalogListUrl", () => {
  it("puts v first and omits the query when defaults", () => {
    expect(catalogListUrl(defaults(), 7)).toBe("/api/catalog?v=7");
    expect(catalogListUrl({ ...defaults(), q: "x", page: 2 }, 7)).toBe("/api/catalog?v=7&q=x&page=2");
  });
});
