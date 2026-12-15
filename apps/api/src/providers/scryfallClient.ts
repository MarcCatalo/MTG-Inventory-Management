
import type { ScryfallSet } from "../catalog/newSets";
import type { ScryfallBulkCard } from "../catalog/scryfallBulk";

const SCRYFALL_BASE_URL = "https://api.scryfall.com";
const USER_AGENT = "MTGInventoryManager/0.2 (private inventory tool)";

/** Headers Scryfall requires on every request, including the bulk file download. */
export const SCRYFALL_HEADERS = {
  Accept: "application/json",
  "User-Agent": USER_AGENT,
} as const;

export interface ScryfallCardSummary {
  id: string;
  oracleId: string | null;
  tcgplayerId: number | null;
  /** TCGplayer product for the foil-etched version, when one exists. */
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

interface ScryfallCardApiResponse {
  id: string;
  oracle_id?: string;
  tcgplayer_id?: number;
  tcgplayer_etched_id?: number;
  name: string;
  set: string;
  set_name: string;
  collector_number: string;
  rarity: string;
  color_identity?: string[];
  image_uris?: Record<string, string>;
  card_faces?: Array<{ image_uris?: Record<string, string> }>;
  prices: {
    usd: string | null;
    usd_foil: string | null;
    usd_etched: string | null;
  };
  finishes?: string[];
  released_at?: string;
}

interface ScryfallListApiResponse<T> {
  data: T[];
}

/** Card data source: search, prints, images and TCGplayer product ids. */
export class ScryfallClient {
  async searchNames(query: string): Promise<string[]> {
    if (query.trim().length < 2) {
      return [];
    }

    const params = new URLSearchParams({ q: query });
    const response = await this.request<{ data: string[] }>(
      `/cards/autocomplete?${params.toString()}`,
    );
    return response.data;
  }

  async searchPrints(name: string): Promise<ScryfallCardSummary[]> {
    const params = new URLSearchParams({
      q: `!"${name}"`,
      unique: "prints",
      order: "released",
    });
    const response = await this.request<
      ScryfallListApiResponse<ScryfallCardApiResponse>
    >(`/cards/search?${params.toString()}`);
    return response.data.map(mapScryfallCard);
  }

  async getCardById(scryfallId: string): Promise<ScryfallCardSummary> {
    return mapScryfallCard(
      await this.request<ScryfallCardApiResponse>(`/cards/${scryfallId}`),
    );
  }

  /** Raw Scryfall card object, as stored in the bulk catalog. */
  async getBulkCard(scryfallId: string): Promise<ScryfallBulkCard> {
    return this.request<ScryfallBulkCard>(`/cards/${scryfallId}`);
  }

  /** Every set Scryfall knows (one request; `/sets` is not paginated). */
  async getSets(): Promise<ScryfallSet[]> {
    return (await this.request<ScryfallListApiResponse<ScryfallSet>>("/sets")).data;
  }

  /** Scryfall serves bulk data as gzipped JSON lines (`jsonl_download_uri`). */
  async getBulkDownloadUri(type: "default_cards"): Promise<string> {
    const response = await this.request<{
      data: Array<{ type: string; jsonl_download_uri?: string }>;
    }>("/bulk-data");
    const uri = response.data.find((item) => item.type === type)?.jsonl_download_uri;
    if (!uri) {
      throw new Error(`Scryfall bulk data "${type}" has no JSON-lines download`);
    }
    return uri;
  }

  private async request<T>(path: string): Promise<T> {
    const response = await fetch(`${SCRYFALL_BASE_URL}${path}`, {
      headers: SCRYFALL_HEADERS,
    });

    if (!response.ok) {
      throw new Error(`Scryfall request failed with ${response.status}`);
    }

    return (await response.json()) as T;
  }
}

function mapScryfallCard(card: ScryfallCardApiResponse): ScryfallCardSummary {
  return {
    id: card.id,
    oracleId: card.oracle_id ?? null,
    tcgplayerId: card.tcgplayer_id ?? null,
    tcgplayerEtchedId: card.tcgplayer_etched_id ?? null,
    name: card.name,
    setCode: card.set,
    setName: card.set_name,
    collectorNumber: card.collector_number,
    rarity: card.rarity,
    colorIdentity: card.color_identity ?? [],
    imageUris: card.image_uris ?? card.card_faces?.[0]?.image_uris ?? null,
    prices: card.prices,
    finishes: card.finishes ?? [],
    releasedAt: card.released_at ?? null,
  };
}
