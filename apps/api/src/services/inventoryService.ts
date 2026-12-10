import type {
  CreateInventoryLotInput,
  InventoryLot,
} from "@mtg-inventory/shared";
import type {
  EditableLotFields,
  InventoryRepository,
  ListLotsOptions,
} from "../repositories/inventoryRepository";
import { lotToCatalogRow, type CatalogRepository } from "../catalog/catalogRepository";
import type { PriceHistoryRepository } from "../repositories/priceHistoryRepository";
import type { TcgcsvPricingService } from "./tcgcsvPricingService";

export class InventoryService {
  constructor(
    private readonly inventoryRepository: InventoryRepository,
    private readonly pricingService: TcgcsvPricingService,
    private readonly priceHistoryRepository: PriceHistoryRepository,
    private readonly catalogRepository: CatalogRepository,
  ) {}

  async createLot(input: CreateInventoryLotInput): Promise<InventoryLot> {
    const lot = await this.inventoryRepository.create(input);
    // Best effort: the lot is already saved, so a catalog hiccup must not turn
    // into a 500 (a retry would duplicate the lot). The next import backfills it.
    try {
      await this.catalogRepository.insertIfMissing(lotToCatalogRow(lot));
    } catch (error) {
      console.error("Could not add catalog row for new lot", lot.id, error);
    }
    return lot;
  }

  listLots(options: ListLotsOptions = {}): Promise<InventoryLot[]> {
    return this.inventoryRepository.list(options);
  }

  getLot(id: number): Promise<InventoryLot> {
    return this.inventoryRepository.getById(id);
  }

  /** Saves edits, then recalculates the selling price (multiplier/condition may have changed). */
  async updateLot(id: number, input: EditableLotFields): Promise<InventoryLot> {
    const lot = await this.inventoryRepository.update(id, input);
    await this.pricingService.recalculate([lot]);
    return this.inventoryRepository.getById(id);
  }

  /** Sets one multiplier on every lot and recalculates every selling price. */
  async applyMultiplierToAll(multiplier: number): Promise<number> {
    const lots = await this.inventoryRepository.setMultiplierForAll(multiplier);
    await this.pricingService.recalculate(lots);
    return lots.length;
  }

  /** Recalculates every lot's selling price from stored prices (e.g. condition % changed). */
  async recalculateAll(): Promise<void> {
    await this.pricingService.recalculate(
      await this.inventoryRepository.list({ includeSoldOut: true }),
    );
  }

  deleteLot(id: number): Promise<void> {
    return this.inventoryRepository.delete(id);
  }

  async refreshLotPrice(id: number): Promise<InventoryLot> {
    const [lot] = await this.pricingService.refreshLots([await this.getLot(id)]);
    if (!lot) {
      throw new Error(`Inventory lot ${id} was not found`);
    }
    return lot;
  }

  /** Refreshes the given lots, or every in-stock lot when no ids are given. */
  async refreshPrices(ids?: number[]): Promise<InventoryLot[]> {
    const lots = ids
      ? await this.inventoryRepository.getByIds(ids)
      : await this.inventoryRepository.list();
    return this.pricingService.refreshLots(lots);
  }

  linkTcgplayerProduct(id: number, groupId: number, productId: number) {
    return this.pricingService.linkProduct(id, groupId, productId);
  }

  async tcgplayerCandidates(id: number, groupId?: number) {
    return this.pricingService.candidates(await this.getLot(id), groupId);
  }

  searchTcgplayerGroups(query: string) {
    return this.pricingService.searchGroups(query);
  }

  priceHistory(id: number, limit?: number) {
    return this.priceHistoryRepository.listForLot(id, limit);
  }
}
