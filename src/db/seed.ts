import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import type { UserRole } from '../shared/types.js';
import { closePool, pool } from './pool.js';

export interface SeedUserDefinition {
  id: string;
  name: string;
  email: string;
  password: string;
  role: UserRole;
}

export const SEED_USERS: readonly SeedUserDefinition[] = [
  {
    id: 'usr_org_a',
    name: 'Organizador A',
    email: 'org-a@catraca.local',
    password: 'OrganizadorA123!',
    role: 'organizer'
  },
  {
    id: 'usr_org_b',
    name: 'Organizador B',
    email: 'org-b@catraca.local',
    password: 'OrganizadorB123!',
    role: 'organizer'
  },
  {
    id: 'usr_part_1',
    name: 'Participante Seed',
    email: 'participante@catraca.local',
    password: 'Participante123!',
    role: 'participant'
  }
];

export async function runSeed(targetPool: Pool = pool): Promise<void> {
  for (const user of SEED_USERS) {
    const passwordHash = await bcrypt.hash(user.password, 10);
    await targetPool.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [user.id, user.name, user.email.toLowerCase(), passwordHash, user.role]
    );
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  runSeed()
    .then(() => {
      console.log('[catraca:seed] Seed completed successfully.');
    })
    .catch((err) => {
      console.error('[catraca:seed] Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closePool();
    });
}
