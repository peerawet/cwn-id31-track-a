import { Pool, PoolClient, QueryResultRow } from "pg";

const g = globalThis as unknown as { __bcPool?: Pool };

export const pool: Pool =
  g.__bcPool ??
  (g.__bcPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 20,
  }));

export async function query<T extends QueryResultRow = any>(text: string, params: any[] = []) {
  return pool.query<T>(text, params);
}

/** Run fn inside a transaction; rollback on throw. */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    try { await c.query("ROLLBACK"); } catch {}
    throw e;
  } finally {
    c.release();
  }
}
