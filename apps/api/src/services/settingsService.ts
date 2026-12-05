import { settingsSchema, type Settings } from "@mtg-inventory/shared";
import type { SettingsRepository } from "../repositories/settingsRepository";

export class SettingsService {
  constructor(private readonly settingsRepository: SettingsRepository) {}

  async getSettings(): Promise<Settings> {
    return settingsSchema.parse(await this.settingsRepository.getAll());
  }

  async updateSettings(values: Partial<Settings>): Promise<Settings> {
    const current = await this.getSettings();
    const next = settingsSchema.parse({ ...current, ...values });
    await this.settingsRepository.update(next);
    return this.getSettings();
  }
}
