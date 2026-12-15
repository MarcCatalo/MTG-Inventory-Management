import type { Db } from "../db/connection";
import { EXCLUDED_SET_TYPES } from "./scryfallBulk";

/** The fields of a Scryfall `/sets` entry the nightly check needs. */
export interface ScryfallSet {
  code: string;
  set_type: string;
  /** "YYYY-MM-DD" */
  released_at?: string;
  digital: boolean;
  card_count: number;
}

const IMPORTED_SETS_KEY = "catalog_imported_sets";

/** Paper sets with cards that have released by `today` ("YYYY-MM-DD"), sorted. */
export function releasedSetCodes(sets: ScryfallSet[], today: string): string[] {
  return sets
    .filter(
      (set) =>
        !set.digital &&
        set.card_count > 0 &&
        set.released_at !== undefined &&
        set.released_at <= today &&
        !EXCLUDED_SET_TYPES.has(set.set_type),
    )
    .map((set) => set.code)
    .sort();
}

/**
 * Sets in `current` that weren't in the list saved at the last import. With nothing saved yet,
 * every set counts as new, so the first nightly run always imports.
 */
export function newSetCodes(current: string[], imported: string[] | null): string[] {
  if (imported === null) return current;
  const known = new Set(imported);
  return current.filter((code) => !known.has(code));
}

/** Today's date in the Philippines (UTC+8, no daylight saving), as "YYYY-MM-DD". */
export function manilaToday(now: Date): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function getImportedSetCodes(db: Db): Promise<string[] | null> {
  const rows = await db.query<{ value: string }>("SELECT value FROM settings WHERE key = $1", [
    IMPORTED_SETS_KEY,
  ]);
  return rows[0] ? (JSON.parse(rows[0].value) as string[]) : null;
}

export async function saveImportedSetCodes(db: Db, codes: string[]): Promise<void> {
  await db.query(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [IMPORTED_SETS_KEY, JSON.stringify(codes)],
  );
}
