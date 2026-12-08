import { describe, expect, it } from "vitest";
import { createTestDatabase } from "./testDatabase";
import { SettingsRepository } from "../repositories/settingsRepository";
import { SettingsService } from "../services/settingsService";

describe("settings service", () => {
  it("seeds and returns default settings", async () => {
    const db = await createTestDatabase();
    const service = new SettingsService(new SettingsRepository(db));

    expect(await service.getSettings()).toMatchObject({
      default_multiplier: "50",
      price_refresh_hours: "24",
      default_language: "en",
      default_condition: "NM",
      theme: "system",
      price_provider: "tcgcsv",
      condition_pct_nm: "100",
      condition_pct_lp: "85",
      condition_pct_mp: "70",
      condition_pct_hp: "55",
      condition_pct_dmg: "40",
      future_tcgplayer_enabled: "false",
    });
  });

  it("persists settings updates", async () => {
    const db = await createTestDatabase();
    const service = new SettingsService(new SettingsRepository(db));

    await service.updateSettings({
      default_multiplier: "60",
      theme: "dark",
      price_refresh_hours: "48",
    });

    expect(await service.getSettings()).toMatchObject({
      default_multiplier: "60",
      theme: "dark",
      price_refresh_hours: "48",
    });
  });
});
