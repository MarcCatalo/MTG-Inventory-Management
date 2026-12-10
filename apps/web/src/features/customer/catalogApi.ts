import type { CatalogCardDetail, CatalogMeta, CatalogPage, CatalogQuery } from "@mtg-inventory/shared";
import { catalogListUrl } from "./catalogUrlState";

// Public, unauthenticated endpoints: deliberately plain fetch (not apiFetch, which sends the admin token).
async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Non-JSON error body; keep the status message.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export function fetchCatalogMeta(signal?: AbortSignal): Promise<CatalogMeta> {
  return getJson<CatalogMeta>("/api/catalog/meta", signal);
}

export function fetchCatalogPage(query: CatalogQuery, version: number, signal?: AbortSignal): Promise<CatalogPage> {
  return getJson<CatalogPage>(catalogListUrl(query, version), signal);
}

export function fetchCatalogCard(scryfallId: string, version: number, signal?: AbortSignal): Promise<CatalogCardDetail> {
  return getJson<CatalogCardDetail>(`/api/catalog/cards/${encodeURIComponent(scryfallId)}?v=${version}`, signal);
}
