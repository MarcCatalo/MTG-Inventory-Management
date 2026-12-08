import type { FoilType, InventoryLot } from "@mtg-inventory/shared";
import type { TcgplayerMatchUpdate } from "../repositories/inventoryRepository";
import {
  productNumber,
  type TcgGroup,
  type TcgProduct,
  type TcgcsvSession,
} from "../providers/tcgcsvClient";

/** Where Scryfall set codes and TCGplayer group abbreviations differ. */
const SET_CODE_ALIASES: Record<string, string> = {
  PLST: "LIST", // The List -> "The List Reprints"
};

/** Looks up a print's current TCGplayer ids (Scryfall adds them over time). */
export interface TcgplayerIdLookup {
  getCardById(scryfallId: string): Promise<{
    tcgplayerId: number | null;
    tcgplayerEtchedId: number | null;
  }>;
}

type LotForMatching = Pick<
  InventoryLot,
  | "scryfallId"
  | "tcgplayerId"
  | "tcgplayerEtchedId"
  | "cardName"
  | "setCode"
  | "setName"
  | "collectorNumber"
  | "foilType"
>;

/** TCGCSV printing name for a lot's finish. Etched has its own product, priced as "Foil". */
export function subTypeForFoil(foilType: FoilType): string {
  return foilType === "nonfoil" ? "Normal" : "Foil";
}

export class TcgplayerMatcher {
  constructor(
    private readonly session: TcgcsvSession,
    private readonly idLookup: TcgplayerIdLookup | null,
  ) {}

  async match(lot: LotForMatching): Promise<TcgplayerMatchUpdate> {
    let { tcgplayerId, tcgplayerEtchedId } = lot;
    const neededId = () => (lot.foilType === "etched" ? tcgplayerEtchedId : tcgplayerId);

    if (neededId() === null && this.idLookup) {
      try {
        const card = await this.idLookup.getCardById(lot.scryfallId);
        tcgplayerId = card.tcgplayerId ?? tcgplayerId;
        tcgplayerEtchedId = card.tcgplayerEtchedId ?? tcgplayerEtchedId;
      } catch {
        // Scryfall unavailable: fall through to name matching.
      }
    }

    const ids = { tcgplayerId, tcgplayerEtchedId };
    const groups = await this.candidateGroups(lot);
    const productId = neededId();

    if (productId !== null) {
      for (const group of groups) {
        const product = (await this.session.getProducts(group.groupId)).find(
          (candidate) => candidate.productId === productId,
        );
        if (product) {
          return { ...ids, ...fromProduct(product), tcgplayerMatch: "exact" };
        }
      }
      // We know the product but not which TCGplayer set holds it.
      return {
        ...ids,
        tcgplayerProductId: productId,
        tcgplayerGroupId: null,
        tcgplayerUrl: null,
        tcgplayerMatch: "unmatched",
      };
    }

    for (const group of groups) {
      const product = pickByName(await this.session.getProducts(group.groupId), lot);
      if (product) {
        return { ...ids, ...fromProduct(product), tcgplayerMatch: "approximate" };
      }
    }

    return {
      ...ids,
      tcgplayerProductId: null,
      tcgplayerGroupId: groups[0]?.groupId ?? null,
      tcgplayerUrl: null,
      tcgplayerMatch: "unmatched",
    };
  }

  /** TCGplayer sets a lot most likely belongs to, best guess first. */
  async candidateGroups(lot: Pick<LotForMatching, "setCode" | "setName">): Promise<TcgGroup[]> {
    const groups = await this.session.getGroups();
    const code = lot.setCode.toUpperCase();
    const abbreviation = SET_CODE_ALIASES[code] ?? code;
    const setName = normalize(lot.setName);

    const byAbbreviation = groups.filter(
      (group) => group.abbreviation?.toUpperCase() === abbreviation,
    );
    const byName = groups.filter((group) => normalize(group.name) === setName);
    return [...new Set([...byAbbreviation, ...byName])];
  }
}

function fromProduct(product: TcgProduct) {
  return {
    tcgplayerProductId: product.productId,
    tcgplayerGroupId: product.groupId,
    tcgplayerUrl: product.url,
  };
}

/**
 * Picks the single product in a set that is this card. Narrows by finish,
 * then collector number, then (for The List) the original set code that
 * TCGplayer puts in parentheses. Returns null unless exactly one remains.
 */
export function pickByName(products: TcgProduct[], lot: LotForMatching): TcgProduct | null {
  const names = new Set([baseName(lot.cardName), baseName(lot.cardName.split(" // ")[0] ?? "")]);
  let candidates = products.filter((product) => names.has(baseName(product.name)));

  const isEtchedName = (product: TcgProduct) => /\betched\b/i.test(product.name);
  candidates = candidates.filter((product) =>
    lot.foilType === "etched" ? isEtchedName(product) : !isEtchedName(product),
  );
  if (candidates.length <= 1) {
    return candidates[0] ?? null;
  }

  const lotNumbers = new Set(
    [lot.collectorNumber, lot.collectorNumber.split("-").pop() ?? ""].map(normalizeNumber),
  );
  const byNumber = candidates.filter((product) => {
    const number = productNumber(product);
    return number !== null && lotNumbers.has(normalizeNumber(number));
  });
  if (byNumber.length === 1) {
    return byNumber[0] ?? null;
  }

  // The List: Scryfall "M14-43" -> TCGplayer "Evolving Wilds (M14)".
  const [prefix] = lot.collectorNumber.includes("-") ? lot.collectorNumber.split("-") : [];
  if (prefix) {
    const byOrigin = candidates.filter((product) =>
      parentheticals(product.name).includes(prefix.toLowerCase()),
    );
    if (byOrigin.length === 1) {
      return byOrigin[0] ?? null;
    }
  }

  return null;
}

function baseName(name: string): string {
  return normalize(name.replace(/\s*\([^)]*\)/g, ""));
}

function parentheticals(name: string): string[] {
  return [...name.matchAll(/\(([^)]*)\)/g)].map((match) => (match[1] ?? "").trim().toLowerCase());
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeNumber(value: string): string {
  return value.trim().toLowerCase().replace(/^0+(?=\w)/, "");
}
