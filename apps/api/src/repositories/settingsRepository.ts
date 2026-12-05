import type { Db } from "../db/connection";

export class SettingsRepository {
  constructor(private readonly db: Db) {}

  async getAll(): Promise<Record<string, string>> {
    const rows = await this.db.query<{ key: string; value: string }>(
      "SELECT key, value FROM settings ORDER BY key",
    );

    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  async update(values: Record<string, string>): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const [key, value] of Object.entries(values)) {
        await tx.query(
          "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
          [key, value],
        );
      }
    });
  }
}
