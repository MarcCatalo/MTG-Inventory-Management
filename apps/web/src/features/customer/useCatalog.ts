import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import type { CatalogCardSummary, CatalogPage, CatalogQuery } from "@mtg-inventory/shared";
import { fetchCatalogCard, fetchCatalogMeta, fetchCatalogPage } from "./catalogApi";
import { preloadImage, preloadTileImages } from "./catalogImages";
import { serializeCatalogQuery } from "./catalogUrlState";

/** Two rows of 7, warmed when the shopper shows intent to open a page. */
const PREFETCH_IMAGES_ON_INTENT = 14;
/** The next page's first row, warmed in idle time after a page loads. */
const PREFETCH_IMAGES_IDLE = 7;

function whenIdle(task: () => void): () => void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(task, { timeout: 2000 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(task, 300);
  return () => window.clearTimeout(id);
}

// Versioned URLs never change content, so version-keyed data is fresh forever.
const pageOptions = (query: CatalogQuery, version: number) => ({
  queryKey: ["catalog", "page", version, serializeCatalogQuery(query)] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchCatalogPage(query, version, signal),
  staleTime: Infinity,
});

const cardOptions = (scryfallId: string, version: number) => ({
  queryKey: ["catalog", "card", version, scryfallId] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchCatalogCard(scryfallId, version, signal),
  staleTime: Infinity,
});

export function useCatalogMeta() {
  return useQuery({
    queryKey: ["catalog", "meta"],
    queryFn: ({ signal }) => fetchCatalogMeta(signal),
    staleTime: 15_000,
  });
}

export function useCatalogPage(query: CatalogQuery) {
  const queryClient = useQueryClient();
  const version = useCatalogMeta().data?.version;
  const result = useQuery({
    ...pageOptions(query, version ?? 0),
    enabled: version !== undefined,
    placeholderData: keepPreviousData,
  });

  const data = result.data;
  const key = serializeCatalogQuery(query);
  useEffect(() => {
    // Skip while showing the previous query's page (keepPreviousData placeholder).
    if (version === undefined || !data || result.isPlaceholderData) return;
    if (data.version !== version || data.page !== query.page || query.page >= data.totalPages) return;
    const next = { ...query, page: query.page + 1 };
    let cancelIdle = () => {};
    void prefetchPage(queryClient, next, version).then(() => {
      const nextPage = queryClient.getQueryData<CatalogPage>(pageOptions(next, version).queryKey);
      if (nextPage) cancelIdle = whenIdle(() => preloadTileImages(nextPage.items, PREFETCH_IMAGES_IDLE));
    });
    return () => cancelIdle();
    // `key` captures every query field.
  }, [queryClient, version, data, result.isPlaceholderData, key]);

  return result;
}

function prefetchPage(queryClient: QueryClient, query: CatalogQuery, version: number) {
  return queryClient.prefetchQuery(pageOptions(query, version));
}

/** For pager buttons: on hover/focus, fetch that page's data and its first two rows of images. */
export function usePrefetchCatalogPage(query: CatalogQuery): (page: number) => void {
  const queryClient = useQueryClient();
  const version = useCatalogMeta().data?.version;
  const key = serializeCatalogQuery(query);
  return useCallback(
    (page: number) => {
      if (version === undefined) return;
      const target = { ...query, page };
      void prefetchPage(queryClient, target, version).then(() => {
        const loaded = queryClient.getQueryData<CatalogPage>(pageOptions(target, version).queryKey);
        if (loaded) preloadTileImages(loaded.items, PREFETCH_IMAGES_ON_INTENT);
      });
    },
    // `key` captures every query field.
    [queryClient, version, key]
  );
}

/**
 * The card's summary from any already-loaded catalog page, so the detail page can draw its
 * image and heading immediately while the full detail (options, other printings) loads.
 */
export function useCachedCardSummary(scryfallId: string): CatalogCardSummary | undefined {
  const queryClient = useQueryClient();
  for (const [, page] of queryClient.getQueriesData<CatalogPage>({ queryKey: ["catalog", "page"] })) {
    const card = page?.items.find((item) => item.scryfallId === scryfallId);
    if (card) return card;
  }
  return undefined;
}

export function useCatalogCard(scryfallId: string | null | undefined) {
  const version = useCatalogMeta().data?.version;
  return useQuery({
    ...cardOptions(scryfallId ?? "", version ?? 0),
    enabled: version !== undefined && !!scryfallId,
  });
}

/** Card hover: fetch the detail data and warm the detail page's first image. */
export function usePrefetchCatalogCard(): (scryfallId: string, detailImage?: string | null) => void {
  const queryClient = useQueryClient();
  const version = useCatalogMeta().data?.version;
  return useCallback(
    (scryfallId: string, detailImage: string | null = null) => {
      if (version === undefined) return;
      void queryClient.prefetchQuery(cardOptions(scryfallId, version));
      preloadImage(detailImage);
    },
    [queryClient, version]
  );
}
