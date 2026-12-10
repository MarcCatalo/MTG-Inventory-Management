import { PGlite, type Transaction } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/connection";

const schemaSql = readFileSync(
  fileURLToPath(new URL("../db/schema.sql", import.meta.url)),
  "utf8",
);

/** In-memory Postgres with the production schema applied. */
export async function createTestDatabase(): Promise<Db> {
  return (await createTestDatabaseWithRaw()).db;
}

/** Same as createTestDatabase, but also exposes the PGlite instance (for raw exec). */
export async function createTestDatabaseWithRaw(): Promise<{ db: Db; pglite: PGlite }> {
  const pglite = new PGlite({ extensions: { pg_trgm } });
  await pglite.exec(schemaSql);

  const wrap = (client: PGlite | Transaction): Db["query"] =>
    async (text, params = []) => {
      const result = await client.query(text, params);
      return result.rows as never[];
    };

  const db: Db = {
    query: wrap(pglite),
    transaction: (fn) =>
      pglite.transaction((tx) => {
        const txDb: Db = { query: wrap(tx), transaction: (inner) => inner(txDb) };
        return fn(txDb);
      }),
  };
  return { db, pglite };
}
