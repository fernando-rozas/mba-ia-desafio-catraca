import { runMigrations } from '../../src/db/migrate.js';
import { closePool, pool } from '../../src/db/pool.js';
import { runSeed } from '../../src/db/seed.js';

export async function setupTestDb(): Promise<void> {
  await runMigrations(pool);
}

export async function resetTestDb(): Promise<void> {
  await pool.query('TRUNCATE TABLE tickets, events, users CASCADE');
}

export async function seedTestDb(): Promise<void> {
  await runSeed(pool);
}

export async function resetAndSeedTestDb(): Promise<void> {
  await resetTestDb();
  await seedTestDb();
}

export async function teardownTestDb(): Promise<void> {
  await closePool(pool);
}

export { pool };
