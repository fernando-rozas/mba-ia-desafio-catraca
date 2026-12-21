import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { ValidationError } from '../../shared/errors.js';
import type { SessionUser, UserRecord, UserRole } from '../../shared/types.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: Date;
}

const signupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Informe seu nome.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Informe um e-mail válido.'),
  password: z
    .string()
    .min(6, 'A senha deve ter pelo menos 6 caracteres.')
});

export interface RegisterParticipantInput {
  name: string;
  email: string;
  password: string;
}

function mapRowToSessionUser(row: Pick<UserRow, 'id' | 'name' | 'email' | 'role'>): SessionUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role
  };
}

export async function findUserById(id: string): Promise<SessionUser | null> {
  const result = await pool.query<Pick<UserRow, 'id' | 'name' | 'email' | 'role'>>(
    'SELECT id, name, email, role FROM users WHERE id = $1',
    [id]
  );

  const row = result.rows[0];
  return row ? mapRowToSessionUser(row) : null;
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const result = await pool.query<UserRow>(
    'SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = $1',
    [normalizedEmail]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt: row.created_at
  };
}

export async function registerParticipant(
  input: RegisterParticipantInput
): Promise<SessionUser> {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(firstIssue?.message ?? 'Dados de cadastro inválidos.');
  }

  const { name, email, password } = parsed.data;
  const existing = await findUserByEmail(email);
  if (existing) {
    throw new ValidationError('Este e-mail já está cadastrado.');
  }

  const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const passwordHash = await bcrypt.hash(password, 10);

  try {
    const result = await pool.query<Pick<UserRow, 'id' | 'name' | 'email' | 'role'>>(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'participant')
       RETURNING id, name, email, role`,
      [id, name, email, passwordHash]
    );
    const created = result.rows[0];
    if (!created) {
      throw new Error('Falha ao criar conta de participante.');
    }
    return mapRowToSessionUser(created);
  } catch (err) {
    const pgError = err as { code?: string };
    if (pgError.code === '23505') {
      throw new ValidationError('Este e-mail já está cadastrado.');
    }
    throw err;
  }
}

export async function authenticateUser(
  email: string,
  password: string
): Promise<SessionUser | null> {
  if (!email || !password) {
    return null;
  }

  const user = await findUserByEmail(email);
  if (!user) {
    return null;
  }

  const matches = await bcrypt.compare(password, user.passwordHash);
  if (!matches) {
    return null;
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role
  };
}
