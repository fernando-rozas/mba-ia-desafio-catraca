import { Pool, type PoolClient } from 'pg';
import { config } from '../config.js';

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 50,
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 30000
});

pool.on('error', (err) => {
  console.error('[catraca:db] Unexpected idle client error:', err);
});

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  targetPool: Pool = pool
): Promise<T> {
  const client = await targetPool.connect();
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

export async function closePool(targetPool: Pool = pool): Promise<void> {
  await targetPool.end();
}
