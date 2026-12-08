import type {
  CreateInventoryLotInput,
  InventoryLot,
} from "@mtg-inventory/shared";
import type {
  InventoryRepository,
  ListLotsOptions,
} from "../repositories/inventoryRepository";
import type { PricingService } from "./pricingService";

export class InventoryService {
  constructor(
    private readonly inventoryRepository: InventoryRepository,
    private readonly pricingService: PricingService,
  ) {}

  createLot(input: CreateInventoryLotInput): Promise<InventoryLot> {
    return this.inventoryRepository.create(input);
  }

  listLots(options: ListLotsOptions = {}): Promise<InventoryLot[]> {
    return this.inventoryRepository.list(options);
  }

  getLot(id: number): Promise<InventoryLot> {
    return this.inventoryRepository.getById(id);
  }

  updateLot(
    id: number,
    input: Parameters<InventoryRepository["update"]>[1],
  ): Promise<InventoryLot> {
    return this.inventoryRepository.update(id, input);
  }

  applyMultiplierToAll(multiplier: number): Promise<number> {
    return this.inventoryRepository.applyMultiplierToAll(multiplier);
  }

  deleteLot(id: number): Promise<void> {
    return this.inventoryRepository.delete(id);
  }

  async refreshLotPrice(id: number): Promise<InventoryLot> {
    return this.pricingService.refreshLotPrice(await this.getLot(id));
  }
}
