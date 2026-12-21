import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { closePool, pool } from './pool.js';

function resolveMigrationsDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const localMigrations = path.resolve(currentDir, 'migrations');
  if (fs.existsSync(localMigrations)) {
    return localMigrations;
  }

  const srcMigrations = path.resolve(process.cwd(), 'src', 'db', 'migrations');
  if (fs.existsSync(srcMigrations)) {
    return srcMigrations;
  }

  throw new Error(
    `Migrations directory not found. Checked: ${localMigrations} and ${srcMigrations}`
  );
}

export async function runMigrations(targetPool: Pool = pool): Promise<string[]> {
  await targetPool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const migrationsDir = resolveMigrationsDir();
  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const appliedResult = await targetPool.query<{ version: string }>(
    'SELECT version FROM schema_migrations'
  );
  const appliedSet = new Set(appliedResult.rows.map((row) => row.version));

  const newlyApplied: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const client = await targetPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
        [file]
      );
      await client.query('COMMIT');
      newlyApplied.push(file);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return newlyApplied;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  runMigrations()
    .then((applied) => {
      if (applied.length > 0) {
        console.log(`[catraca:migrate] Applied migrations: ${applied.join(', ')}`);
      } else {
        console.log('[catraca:migrate] Schema already up to date.');
      }
    })
    .catch((err) => {
      console.error('[catraca:migrate] Migration failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closePool();
    });
}
