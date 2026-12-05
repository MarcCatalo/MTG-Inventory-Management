import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/connection";

const schemaSql = readFileSync(
  fileURLToPath(new URL("../db/schema.sql", import.meta.url)),
  "utf8",
);

/** In-memory Postgres with the production schema applied. */
export async function createTestDatabase(): Promise<Db> {
  const pglite = new PGlite();
  await pglite.exec(schemaSql);

  const wrap = (client: PGlite | Transaction): Db["query"] =>
    async (text, params = []) => {
      const result = await client.query(text, params);
      return result.rows as never[];
    };

  return {
    query: wrap(pglite),
    transaction: (fn) =>
      pglite.transaction((tx) => {
        const txDb: Db = { query: wrap(tx), transaction: (inner) => inner(txDb) };
        return fn(txDb);
      }),
  };
}
