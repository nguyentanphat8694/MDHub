import pg from 'pg';
import { loadConfig } from '../config.js';

const { Pool } = pg;

export type DbClient = pg.PoolClient;
export type DbPool = pg.Pool;

let sharedPool: pg.Pool | null = null;

export function createPool(databaseUrl?: string): pg.Pool {
  const url = databaseUrl ?? loadConfig().databaseUrl;
  return new Pool({ connectionString: url });
}

export function getPool(): pg.Pool {
  if (!sharedPool) {
    sharedPool = createPool();
  }
  return sharedPool;
}

export async function closePool(): Promise<void> {
  if (sharedPool) {
    await sharedPool.end();
    sharedPool = null;
  }
}

export async function withTransaction<T>(
  pool: pg.Pool,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
