import type {
  CreateInventoryLotInput,
  CreateSaleInput,
  InventoryLot,
  Settings,
} from "@mtg-inventory/shared";
import { getAccessToken, signOut } from "./auth";

export interface CardPrint {
  id: string;
  oracleId: string | null;
  tcgplayerId: number | null;
  tcgplayerEtchedId: number | null;
  name: string;
  setCode: string;
  setName: string;
  collectorNumber: string;
  rarity: string;
  colorIdentity: string[];
  imageUris: Record<string, string> | null;
  prices: {
    usd: string | null;
    usd_foil: string | null;
    usd_etched: string | null;
  };
  finishes: string[];
  releasedAt: string | null;
}

export interface SaleRecord {
  id: number;
  sellDate: string;
  buyerOrChannel: string | null;
  notes: string | null;
  actualTotalPhp: number;
  suggestedTotalPhp: number;
  realizedPnlPhp: number;
  createdAt: string;
  items: Array<{
    id: number;
    inventoryLotId: number;
    cardName: string;
    setCode: string;
    condition: string;
    foilType: string;
    qtySold: number;
    buyPricePhpPerCopy: number;
    marketPriceUsdAtSale: number | null;
    multiplierUsed: number;
    suggestedPricePhpPerCopy: number | null;
    actualSellPricePhpPerCopy: number;
    realizedPnlPhp: number;
    notes: string | null;
  }>;
}

export async function searchCardNames(query: string): Promise<string[]> {
  const response = await apiFetch(`/api/cards/search?q=${encodeURIComponent(query)}`);
  await assertOk(response);
  const body = (await response.json()) as { names: string[] };
  return body.names;
}

export async function fetchCardPrints(name: string): Promise<CardPrint[]> {
  const response = await apiFetch(`/api/cards/prints?name=${encodeURIComponent(name)}`);
  await assertOk(response);
  const body = (await response.json()) as { cards: CardPrint[] };
  return body.cards;
}

export async function fetchInventoryLots(options?: {
  includeSoldOut?: boolean;
}): Promise<InventoryLot[]> {
  const params = new URLSearchParams();
  if (options?.includeSoldOut) {
    params.set("includeSoldOut", "true");
  }
  const response = await apiFetch(`/api/inventory${params.size ? `?${params}` : ""}`);
  await assertOk(response);
  const body = (await response.json()) as { lots: InventoryLot[] };
  return body.lots;
}

export async function updateInventoryLot(
  id: number,
  input: Partial<InventoryLot>,
): Promise<InventoryLot> {
  const response = await apiFetch(`/api/inventory/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  await assertOk(response);
  const body = (await response.json()) as { lot: InventoryLot };
  return body.lot;
}

export async function applyMultiplierToAllLots(multiplier: number): Promise<number> {
  const response = await apiFetch("/api/inventory/apply-multiplier", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ multiplier }),
  });
  await assertOk(response);
  const body = (await response.json()) as { updated: number };
  return body.updated;
}

export interface TcgplayerGroup {
  groupId: number;
  name: string;
  abbreviation: string | null;
}

export interface TcgplayerCandidate {
  productId: number;
  name: string;
  number: string | null;
  url: string;
  listedMedianUsd: number | null;
  marketPriceUsd: number | null;
  likelyMatch: boolean;
}

export interface PriceHistoryEntry {
  id: number;
  listedMedianUsd: number | null;
  marketPriceUsd: number | null;
  conditionPctUsed: number | null;
  multiplierUsed: number;
  priceBasis: "listed_median" | "market" | null;
  suggestedPricePhpRounded: number | null;
  fetchedAt: string;
  sourceUpdatedAt: string | null;
  status: "success" | "missing_price" | "failed";
  errorMessage: string | null;
}

export async function fetchTcgplayerCandidates(
  lotId: number,
  groupId?: number,
): Promise<{ group: TcgplayerGroup | null; products: TcgplayerCandidate[] }> {
  const query = groupId ? `?groupId=${groupId}` : "";
  const response = await apiFetch(`/api/inventory/${lotId}/tcgplayer-candidates${query}`);
  await assertOk(response);
  return (await response.json()) as {
    group: TcgplayerGroup | null;
    products: TcgplayerCandidate[];
  };
}

export async function searchTcgplayerGroups(query: string): Promise<TcgplayerGroup[]> {
  const params = new URLSearchParams({ q: query });
  const response = await apiFetch(`/api/tcgplayer/groups?${params.toString()}`);
  await assertOk(response);
  return ((await response.json()) as { groups: TcgplayerGroup[] }).groups;
}

export async function linkTcgplayerProduct(
  lotId: number,
  groupId: number,
  productId: number,
): Promise<InventoryLot> {
  const response = await apiFetch(`/api/inventory/${lotId}/tcgplayer-link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ groupId, productId }),
  });
  await assertOk(response);
  return ((await response.json()) as { lot: InventoryLot }).lot;
}

export async function fetchPriceHistory(lotId: number): Promise<PriceHistoryEntry[]> {
  const response = await apiFetch(`/api/inventory/${lotId}/price-history`);
  await assertOk(response);
  return ((await response.json()) as { entries: PriceHistoryEntry[] }).entries;
}

export async function deleteInventoryLot(id: number): Promise<void> {
  const response = await apiFetch(`/api/inventory/${id}`, { method: "DELETE" });
  await assertOk(response);
}

export async function refreshInventoryPrices(ids?: number[]): Promise<InventoryLot[]> {
  const response = await apiFetch("/api/prices/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ids ? { inventoryLotIds: ids } : {}),
  });
  await assertOk(response);
  const body = (await response.json()) as { lots: InventoryLot[] };
  return body.lots;
}

export async function createSale(input: CreateSaleInput): Promise<void> {
  const response = await apiFetch("/api/sales", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  await assertOk(response);
}

export async function fetchSales(): Promise<SaleRecord[]> {
  const response = await apiFetch("/api/sales");
  await assertOk(response);
  const body = (await response.json()) as { sales: SaleRecord[] };
  return body.sales;
}

export async function fetchSettings(): Promise<Settings> {
  const response = await apiFetch("/api/settings");
  await assertOk(response);
  return (await response.json()) as Settings;
}

export async function updateSettings(input: Partial<Settings>): Promise<Settings> {
  const response = await apiFetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  await assertOk(response);
  return (await response.json()) as Settings;
}

export async function createInventoryLot(
  input: CreateInventoryLotInput,
): Promise<InventoryLot> {
  const response = await apiFetch("/api/inventory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  await assertOk(response);
  const body = (await response.json()) as { lot: InventoryLot };
  return body.lot;
}

/** fetch() that attaches the admin's Supabase access token when signed in. */
async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401 && token) {
    // Session was revoked or expired server-side; drop it so the login screen shows.
    await signOut();
  }
  return response;
}

/** Throws with the server's own message when it sent one (validation, not found, not enough stock). */
async function assertOk(response: Response): Promise<void> {
  if (response.ok) return;
  let message = `Request failed with ${response.status}`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error) message = body.error;
  } catch {
    // not JSON; keep the status message
  }
  throw new Error(message);
}
