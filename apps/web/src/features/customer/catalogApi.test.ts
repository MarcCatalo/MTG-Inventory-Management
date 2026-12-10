import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogQuerySchema } from "@mtg-inventory/shared";
import { fetchCatalogCard, fetchCatalogMeta, fetchCatalogPage } from "./catalogApi";

function mockFetch(body: unknown, status = 200) {
  const spy = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", spy);
  return spy;
}

afterEach(() => vi.unstubAllGlobals());

describe("catalog fetchers", () => {
  it("fetchCatalogPage calls the versioned URL with no Authorization header", async () => {
    const spy = mockFetch({ items: [] });
    const signal = new AbortController().signal;
    await fetchCatalogPage(catalogQuerySchema.parse({ q: "bolt" }), 4, signal);
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url).toBe("/api/catalog?v=4&q=bolt");
    expect(JSON.stringify(init?.headers ?? {}).toLowerCase()).not.toContain("authorization");
    expect(init?.signal).toBe(signal);
  });

  it("fetchCatalogMeta and fetchCatalogCard hit the right URLs", async () => {
    const spy = mockFetch({ version: 1 });
    await fetchCatalogMeta();
    await fetchCatalogCard("abc 1", 9);
    expect(spy.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      "/api/catalog/meta",
      "/api/catalog/cards/abc%201?v=9",
    ]);
  });

  it("throws on non-2xx", async () => {
    mockFetch({ error: "nope" }, 404);
    await expect(fetchCatalogCard("x", 1)).rejects.toThrow(/nope|404/);
  });
});
