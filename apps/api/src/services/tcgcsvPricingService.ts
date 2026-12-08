import {
  calculateSellingPricePhp,
  conditionPctFromSettings,
  type ConditionPct,
  type InventoryLot,
} from "@mtg-inventory/shared";
import type { InventoryRepository } from "../repositories/inventoryRepository";
import type {
  PriceHistoryRepository,
  PriceHistoryStatus,
} from "../repositories/priceHistoryRepository";
import {
  productNumber,
  TcgcsvSession,
  type TcgGroup,
  type TcgcsvSource,
} from "../providers/tcgcsvClient";
import type { SettingsService } from "./settingsService";
import {
  pickByName,
  subTypeForFoil,
  TcgplayerMatcher,
  type TcgplayerIdLookup,
} from "./tcgplayerMatcher";

const PROVIDER = {
  provider: "tcgcsv",
  providerLabel: "TCGplayer via TCGCSV",
  priceMetric: "tcgplayer_listed_median",
} as const;

export interface ProductCandidate {
  productId: number;
  name: string;
  number: string | null;
  url: string;
  listedMedianUsd: number | null;
  marketPriceUsd: number | null;
  likelyMatch: boolean;
}

interface RefreshContext {
  session: TcgcsvSession;
  matcher: TcgplayerMatcher;
  conditionPct: ConditionPct;
  sourceUpdatedAt: string | null;
  fetchedAt: string;
}

export class TcgcsvPricingService {
  constructor(
    private readonly inventoryRepository: InventoryRepository,
    private readonly priceHistoryRepository: PriceHistoryRepository,
    private readonly source: TcgcsvSource,
    private readonly idLookup: TcgplayerIdLookup | null,
    private readonly settingsService: SettingsService,
  ) {}

  /** Matches (if needed) and prices each lot from today's TCGCSV data. */
  async refreshLots(lots: InventoryLot[]): Promise<InventoryLot[]> {
    if (lots.length === 0) {
      return [];
    }

    const session = new TcgcsvSession(this.source);
    const context: RefreshContext = {
      session,
      matcher: new TcgplayerMatcher(session, this.idLookup),
      conditionPct: await this.conditionPct(),
      sourceUpdatedAt: await this.source.getLastUpdated().catch(() => null),
      fetchedAt: new Date().toISOString(),
    };

    const results: InventoryLot[] = [];
    for (const lot of lots) {
      results.push(await this.refreshOne(lot, context));
    }
    return results;
  }

  /**
   * Recalculates selling prices from the prices already stored on each lot,
   * e.g. after a multiplier or condition % change. No network calls.
   */
  async recalculate(lots: InventoryLot[]): Promise<void> {
    const conditionPct = await this.conditionPct();
    await this.inventoryRepository.setSuggestedPrices(
      lots.map((lot) => ({
        id: lot.id,
        suggestedPricePhp:
          calculateSellingPricePhp({
            listedMedianUsd: lot.listedMedianUsd,
            marketPriceUsd: lot.marketPriceUsd,
            conditionPct: conditionPct[lot.condition],
            multiplier: lot.multiplier,
          })?.rounded ?? null,
      })),
    );
  }

  /** Admin picked or confirmed the TCGplayer product for a lot. */
  async linkProduct(lotId: number, groupId: number, productId: number): Promise<InventoryLot> {
    const product = (await this.source.getProducts(groupId)).find(
      (candidate) => candidate.productId === productId,
    );
    if (!product) {
      throw new Error(`TCGplayer product ${productId} is not in set ${groupId}`);
    }

    const lot = await this.inventoryRepository.updateTcgplayerMatch(lotId, {
      tcgplayerProductId: product.productId,
      tcgplayerGroupId: product.groupId,
      tcgplayerUrl: product.url,
      tcgplayerMatch: "manual",
    });
    const [refreshed] = await this.refreshLots([lot]);
    return refreshed ?? lot;
  }

  /** Products a lot could be linked to, best guesses first. */
  async candidates(
    lot: InventoryLot,
    groupId?: number,
  ): Promise<{ group: TcgGroup | null; products: ProductCandidate[] }> {
    const session = new TcgcsvSession(this.source);
    const groups = await session.getGroups();
    const resolvedGroupId =
      groupId ??
      lot.tcgplayerGroupId ??
      (await new TcgplayerMatcher(session, null).candidateGroups(lot))[0]?.groupId;
    const group = groups.find((candidate) => candidate.groupId === resolvedGroupId) ?? null;
    if (!group) {
      return { group: null, products: [] };
    }

    const [products, prices] = await Promise.all([
      session.getProducts(group.groupId),
      session.getPrices(group.groupId),
    ]);
    const subType = subTypeForFoil(lot.foilType);
    const best = pickByName(products, lot);
    const firstWord = lot.cardName.split(/\s+/)[0]?.toLowerCase() ?? "";

    return {
      group,
      products: products
        .map((product) => {
          const price = prices.find(
            (row) => row.productId === product.productId && row.subTypeName === subType,
          );
          return {
            productId: product.productId,
            name: product.name,
            number: productNumber(product),
            url: product.url,
            listedMedianUsd: price?.midPrice ?? null,
            marketPriceUsd: price?.marketPrice ?? null,
            likelyMatch:
              product.productId === best?.productId ||
              product.productId === lot.tcgplayerProductId ||
              product.name.toLowerCase().startsWith(firstWord),
          };
        })
        .sort(
          (a, b) => Number(b.likelyMatch) - Number(a.likelyMatch) || a.name.localeCompare(b.name),
        ),
    };
  }

  async searchGroups(query: string): Promise<TcgGroup[]> {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) {
      return [];
    }
    const groups = await this.source.getGroups();
    return groups
      .filter(
        (group) =>
          group.name.toLowerCase().includes(needle) ||
          group.abbreviation?.toLowerCase() === needle,
      )
      .slice(0, 25);
  }

  private async refreshOne(lot: InventoryLot, context: RefreshContext): Promise<InventoryLot> {
    try {
      let current = lot;
      if (current.tcgplayerMatch === "pending" || current.tcgplayerMatch === "unmatched") {
        current = await this.inventoryRepository.updateTcgplayerMatch(
          lot.id,
          await context.matcher.match(current),
        );
      }

      if (current.tcgplayerProductId === null || current.tcgplayerGroupId === null) {
        return this.recordNoPrice(current, context, "No TCGplayer product linked");
      }

      const subType = subTypeForFoil(current.foilType);
      const row = (await context.session.getPrices(current.tcgplayerGroupId)).find(
        (price) =>
          price.productId === current.tcgplayerProductId && price.subTypeName === subType,
      );
      const conditionPct = context.conditionPct[current.condition];
      const selling = row
        ? calculateSellingPricePhp({
            listedMedianUsd: row.midPrice,
            marketPriceUsd: row.marketPrice,
            conditionPct,
            multiplier: current.multiplier,
          })
        : null;

      if (!row || !selling) {
        return this.recordNoPrice(current, context, `No ${subType} price on TCGplayer`);
      }

      const updated = await this.inventoryRepository.updatePricing({
        id: current.id,
        listedMedianUsd: row.midPrice,
        marketPriceUsd: row.marketPrice,
        lowPriceUsd: row.lowPrice,
        suggestedPricePhp: selling.rounded,
        priceLastUpdated: context.fetchedAt,
      });

      const alreadyRecorded =
        context.sourceUpdatedAt !== null &&
        (await this.priceHistoryRepository.hasSuccessForSource(
          current.id,
          context.sourceUpdatedAt,
        ));
      if (!alreadyRecorded) {
        await this.priceHistoryRepository.create({
          ...PROVIDER,
          inventoryLotId: current.id,
          listedMedianUsd: row.midPrice,
          marketPriceUsd: row.marketPrice,
          lowPriceUsd: row.lowPrice,
          multiplierUsed: current.multiplier,
          conditionPctUsed: conditionPct,
          priceBasis: selling.basis,
          suggestedPricePhpRaw: selling.raw,
          suggestedPricePhpRounded: selling.rounded,
          foilType: current.foilType,
          tcgplayerProductId: current.tcgplayerProductId,
          sourceUpdatedAt: context.sourceUpdatedAt,
          fetchedAt: context.fetchedAt,
          status: "success",
          errorMessage: null,
        });
      }
      return updated;
    } catch (error) {
      // Keep the last known prices on a transient failure; just log it.
      await this.recordHistory(lot, context, "failed", errorMessage(error));
      return this.inventoryRepository.getById(lot.id);
    }
  }

  private async recordNoPrice(
    lot: InventoryLot,
    context: RefreshContext,
    message: string,
  ): Promise<InventoryLot> {
    await this.recordHistory(lot, context, "missing_price", message);
    return this.inventoryRepository.updatePricing({
      id: lot.id,
      listedMedianUsd: null,
      marketPriceUsd: null,
      lowPriceUsd: null,
      suggestedPricePhp: null,
      priceLastUpdated: context.fetchedAt,
    });
  }

  private async recordHistory(
    lot: InventoryLot,
    context: RefreshContext,
    status: PriceHistoryStatus,
    message: string,
  ): Promise<void> {
    await this.priceHistoryRepository.create({
      ...PROVIDER,
      inventoryLotId: lot.id,
      marketPriceUsd: null,
      multiplierUsed: lot.multiplier,
      conditionPctUsed: context.conditionPct[lot.condition],
      suggestedPricePhpRaw: null,
      suggestedPricePhpRounded: null,
      foilType: lot.foilType,
      tcgplayerProductId: lot.tcgplayerProductId,
      sourceUpdatedAt: context.sourceUpdatedAt,
      fetchedAt: context.fetchedAt,
      status,
      errorMessage: message,
    });
  }

  private async conditionPct(): Promise<ConditionPct> {
    return conditionPctFromSettings(await this.settingsService.getSettings());
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown pricing error";
}
