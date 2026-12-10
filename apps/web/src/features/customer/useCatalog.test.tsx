import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogQuerySchema } from "@mtg-inventory/shared";
import { useCatalogPage } from "./useCatalog";

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => vi.unstubAllGlobals());

describe("useCatalogPage", () => {
  it("waits for meta, fetches the versioned page, then prefetches the next page", async () => {
    const spy = vi.fn(async (url: string) => {
      if (url === "/api/catalog/meta") return new Response(JSON.stringify({ version: 5 }));
      const page = url.includes("page=2") ? 2 : 1;
      return new Response(JSON.stringify({ items: [], total: 100, page, pageSize: 60, totalPages: 2, version: 5 }));
    });
    vi.stubGlobal("fetch", spy);

    const { result } = renderHook(() => useCatalogPage(catalogQuerySchema.parse({})), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data?.page).toBe(1));
    await waitFor(() => expect(spy.mock.calls.map((c) => c[0])).toContain("/api/catalog?v=5&page=2"));
    expect(spy.mock.calls.map((c) => c[0])).toContain("/api/catalog?v=5");
    // Page 2 is the last page, so nothing beyond it is requested.
    expect(spy.mock.calls.some((c) => String(c[0]).includes("page=3"))).toBe(false);
  });
});
