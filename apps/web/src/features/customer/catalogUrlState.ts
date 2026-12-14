import { catalogQuerySchema, type CatalogQuery } from "@mtg-inventory/shared";

/** Parses a URL search string; invalid individual fields fall back to their defaults. */
export function parseCatalogSearch(search: string): CatalogQuery {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const raw: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    raw[key] = values.length === 1 ? (values[0] as string) : values;
  }

  // Drop the keys zod reports as invalid until the rest parses.
  for (let attempt = 0; attempt <= Object.keys(raw).length; attempt++) {
    const result = catalogQuerySchema.safeParse(raw);
    if (result.success) return result.data;
    const bad = new Set(result.error.issues.map((issue) => String(issue.path[0])));
    const before = Object.keys(raw).length;
    for (const key of bad) delete raw[key];
    if (Object.keys(raw).length === before) break;
  }
  return catalogQuerySchema.parse({});
}

const DEFAULTS = catalogQuerySchema.parse({});

function enc(value: string | number): string {
  return encodeURIComponent(String(value));
}

/** Canonical query string (no leading "?"): fixed key order, defaults omitted, lists sorted. */
export function serializeCatalogQuery(query: CatalogQuery): string {
  const parts: string[] = [];
  const add = (key: string, value: string | number) => parts.push(`${key}=${value}`);
  const list = (key: string, values: readonly string[] | undefined) => {
    if (values && values.length > 0) add(key, [...values].sort().map(enc).join(","));
  };
  const flag = (key: string, value: boolean | undefined) => {
    if (value !== undefined) add(key, value ? "1" : "0");
  };

  if (query.q) add("q", enc(query.q));
  list("colors", query.colors);
  if (query.colorMode !== DEFAULTS.colorMode) add("colorMode", query.colorMode);
  flag("colorless", query.colorless);
  flag("multicolor", query.multicolor);
  list("rarity", query.rarity);
  list("finish", query.finish);
  list("condition", query.condition);
  list("format", query.format);
  list("set", query.set);
  list("type", query.type);
  if (query.minPrice !== undefined) add("minPrice", query.minPrice);
  if (query.maxPrice !== undefined) add("maxPrice", query.maxPrice);
  if (query.inStock !== DEFAULTS.inStock) add("inStock", query.inStock ? "1" : "0");
  if (query.printings !== DEFAULTS.printings) add("printings", query.printings);
  if (query.sort !== DEFAULTS.sort) add("sort", query.sort);
  if (query.page !== DEFAULTS.page) add("page", query.page);
  if (query.pageSize !== DEFAULTS.pageSize) add("pageSize", query.pageSize);
  return parts.join("&");
}

export function catalogListUrl(query: CatalogQuery, version: number): string {
  const s = serializeCatalogQuery(query);
  return `/api/catalog?v=${version}${s ? `&${s}` : ""}`;
}
