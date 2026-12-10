import type { Db } from "../db/connection";

export async function getCatalogVersion(db: Db): Promise<number> {
  const rows = await db.query<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'catalog_version'",
  );
  return Number(rows[0]?.value ?? 1);
}

export async function bumpCatalogVersion(db: Db): Promise<number> {
  const rows = await db.query<{ value: string }>(
    `UPDATE settings SET value = (value::int + 1)::text
     WHERE key = 'catalog_version' RETURNING value`,
  );
  const row = rows[0];
  if (!row) throw new Error("catalog_version setting is missing");
  return Number(row.value);
}
