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

  it("does not prefetch from a placeholder page when the query changes", async () => {
    let releaseSecond: () => void = () => undefined;
    const gate = new Promise<void>((r) => (releaseSecond = r));
    const spy = vi.fn(async (url: string) => {
      if (url === "/api/catalog/meta") return new Response(JSON.stringify({ version: 5 }));
      if (url.includes("q=zap")) await gate;
      const m = /page=(\d+)/.exec(url);
      const page = m ? Number(m[1]) : 1;
      const totalPages = url.includes("q=zap") ? 1 : 3;
      return new Response(JSON.stringify({ items: [], total: 1, page, pageSize: 60, totalPages, version: 5 }));
    });
    vi.stubGlobal("fetch", spy);

    const { result, rerender } = renderHook(({ q }: { q?: string }) => useCatalogPage(catalogQuerySchema.parse({ q })), {
      wrapper: wrapper(),
      initialProps: {} as { q?: string },
    });
    await waitFor(() => expect(result.current.data?.page).toBe(1));
    await waitFor(() => expect(spy.mock.calls.map((c) => c[0])).toContain("/api/catalog?v=5&page=2"));
    const before = spy.mock.calls.length;

    rerender({ q: "zap" });
    await waitFor(() => expect(result.current.isPlaceholderData).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    // Only the new query's own fetch; nothing prefetched off the stale placeholder.
    expect(spy.mock.calls.slice(before).map((c) => c[0])).toEqual(["/api/catalog?v=5&q=zap"]);

    releaseSecond();
    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false));
    await new Promise((r) => setTimeout(r, 50));
    // New query has totalPages 1, so no page 2 request for it.
    expect(spy.mock.calls.slice(before).map((c) => c[0])).toEqual(["/api/catalog?v=5&q=zap"]);
  });
});
