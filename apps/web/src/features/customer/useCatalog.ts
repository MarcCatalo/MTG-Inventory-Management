import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import type { CatalogQuery } from "@mtg-inventory/shared";
import { fetchCatalogCard, fetchCatalogMeta, fetchCatalogPage } from "./catalogApi";
import { serializeCatalogQuery } from "./catalogUrlState";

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
    staleTime: 60_000,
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
    void prefetchPage(queryClient, { ...query, page: query.page + 1 }, version);
    // `key` captures every query field.
  }, [queryClient, version, data, result.isPlaceholderData, key]);

  return result;
}

function prefetchPage(queryClient: QueryClient, query: CatalogQuery, version: number) {
  return queryClient.prefetchQuery(pageOptions(query, version));
}

export function useCatalogCard(scryfallId: string | null | undefined) {
  const version = useCatalogMeta().data?.version;
  return useQuery({
    ...cardOptions(scryfallId ?? "", version ?? 0),
    enabled: version !== undefined && !!scryfallId,
  });
}

export function usePrefetchCatalogCard(): (scryfallId: string) => void {
  const queryClient = useQueryClient();
  const version = useCatalogMeta().data?.version;
  return useCallback(
    (scryfallId: string) => {
      if (version === undefined) return;
      void queryClient.prefetchQuery(cardOptions(scryfallId, version));
    },
    [queryClient, version]
  );
}
