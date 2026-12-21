import crypto from 'node:crypto';
import type { Response } from 'express';
import { config } from '../../config.js';
import type { UserRole } from '../../shared/types.js';

export const SESSION_COOKIE_NAME = 'catraca_session';

export interface SessionPayload {
  userId: string;
  role: UserRole;
}

function computeSignature(encodedPayload: string): Buffer {
  return crypto
    .createHmac('sha256', config.sessionSecret)
    .update(encodedPayload)
    .digest();
}

export function signSessionToken(payload: SessionPayload): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const signature = computeSignature(encodedPayload).toString('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  const expectedBuf = computeSignature(encodedPayload);
  let providedBuf: Buffer;
  try {
    providedBuf = Buffer.from(providedSig, 'base64url');
  } catch {
    return null;
  }

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const raw = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as Record<string, unknown>).userId !== 'string' ||
      ((parsed as Record<string, unknown>).role !== 'participant' &&
        (parsed as Record<string, unknown>).role !== 'organizer')
    ) {
      return null;
    }

    const userId = (parsed as { userId: string }).userId.trim();
    const role = (parsed as { role: UserRole }).role;
    if (!userId) {
      return null;
    }

    return { userId, role };
  } catch {
    return null;
  }
}

export function setSessionCookie(res: Response, payload: SessionPayload): void {
  const token = signSessionToken(payload);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/'
  });
}
