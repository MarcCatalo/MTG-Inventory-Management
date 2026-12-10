import pg from "pg";

/**
 * Minimal async query interface shared by the production Postgres pool
 * (Supabase) and the in-memory PGlite database used in tests.
 * Parameters use Postgres positional placeholders ($1, $2, ...).
 */
export interface Db {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<T[]>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

export function createDatabase(
  connectionString = process.env.DATABASE_URL,
): Db & { end(): Promise<void> } {
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Use the Supabase transaction pooler connection string.",
    );
  }

  const pool = new pg.Pool({
    connectionString,
    // Serverless functions: keep the pool tiny and let Supabase's pooler fan in.
    max: Number(process.env.DATABASE_POOL_MAX ?? 3),
    ssl: { rejectUnauthorized: false },
  });

  const wrap = (client: pg.Pool | pg.PoolClient): Db["query"] =>
    async (text, params = []) => {
      const result = await client.query(text, params);
      return result.rows;
    };

  return {
    query: wrap(pool),
    end: () => pool.end(),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const tx: Db = {
          query: wrap(client),
          transaction: (inner) => inner(tx),
        };
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

/** Returns the first row of a query that must produce one (INSERT ... RETURNING, lookups). */
export function firstRow<T>(rows: T[], description: string): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`${description} was not found`);
  }
  return row;
}
