import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../../config.js';
import { pool } from '../../db/pool.js';
import { asyncHandler } from '../../shared/errors.js';
import { escapeHtml, renderLayout } from '../../shared/layout.js';
import { findUserById } from './service.js';
import {
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  verifySessionToken
} from './session.js';

function renderForbiddenPage(
  res: Response,
  req: Request,
  message: string
): void {
  res.status(403).send(
    renderLayout({
      title: 'Acesso negado',
      user: req.currentUser ?? null,
      body: `
        <section class="card">
          <h1>Acesso negado</h1>
          <p>${escapeHtml(message)}</p>
          <p><a href="/">Voltar para a vitrine</a></p>
        </section>
      `
    })
  );
}

export const attachCurrentUser = asyncHandler(
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    req.currentUser = null;
    res.locals.user = null;

    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawCookie = cookies?.[SESSION_COOKIE_NAME];

    if (typeof rawCookie !== 'string' || rawCookie.length === 0) {
      next();
      return;
    }

    const payload = verifySessionToken(rawCookie);
    if (!payload) {
      clearSessionCookie(res);
      next();
      return;
    }

    const user = await findUserById(payload.userId);
    if (!user || user.role !== payload.role) {
      clearSessionCookie(res);
      next();
      return;
    }

    req.currentUser = user;
    res.locals.user = user;
    next();
  }
);

export function requireParticipant(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.currentUser) {
    res.redirect(302, '/login');
    return;
  }

  if (req.currentUser.role !== 'participant') {
    renderForbiddenPage(
      res,
      req,
      'Esta página é exclusiva para participantes.'
    );
    return;
  }

  next();
}

export function requireOrganizer(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.currentUser) {
    res.redirect(302, '/login');
    return;
  }

  if (req.currentUser.role !== 'organizer') {
    renderForbiddenPage(
      res,
      req,
      'Você não tem permissão para acessar esta área.'
    );
    return;
  }

  next();
}

export const requireEventOwner = asyncHandler(
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.currentUser) {
      res.redirect(302, '/login');
      return;
    }

    if (req.currentUser.role !== 'organizer') {
      renderForbiddenPage(
        res,
        req,
        'Evento não encontrado ou acesso negado'
      );
      return;
    }

    const rawId = req.params.id ?? req.params.eventId;
    const eventId = Array.isArray(rawId) ? rawId[0] : rawId;

    if (!eventId) {
      renderForbiddenPage(
        res,
        req,
        'Evento não encontrado ou acesso negado'
      );
      return;
    }

    const result = await pool.query<{ id: string; organizer_id: string }>(
      'SELECT id, organizer_id FROM events WHERE id = $1',
      [eventId]
    );

    const event = result.rows[0];
    if (!event || event.organizer_id !== req.currentUser.id) {
      renderForbiddenPage(
        res,
        req,
        'Evento não encontrado ou acesso negado'
      );
      return;
    }

    next();
  }
);

function constantTimeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function requirePartnerApiKey(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const provided = req.header('X-Api-Key');
  const expected = config.partnerApiKey;

  if (!provided || !expected || !constantTimeEquals(provided, expected)) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }

  next();
}
