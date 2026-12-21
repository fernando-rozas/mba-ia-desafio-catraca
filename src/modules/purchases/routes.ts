import { Router, type Request, type Response } from 'express';
import { asyncHandler } from '../../shared/errors.js';
import type { FlashMessage } from '../../shared/layout.js';
import { requireParticipant } from '../auth/middleware.js';
import { listPublicEvents } from '../events/service.js';
import { renderStorefrontPage } from '../events/views.js';
import {
  createPurchase,
  EventNotAvailableError,
  InvalidCardError,
  listUserTickets,
  SoldOutError
} from './service.js';
import { renderMyTicketsPage } from './views.js';

function getStringField(body: unknown, key: string): string {
  if (typeof body !== 'object' || body === null) {
    return '';
  }
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

function getParamEventId(req: Request): string {
  const raw = req.params.eventId;
  return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
}

function getPurchasedFlash(query: Request['query']): FlashMessage | null {
  const raw = query.purchased;
  const code = typeof raw === 'string' ? raw.trim() : '';
  if (code.length === 0) {
    return null;
  }
  return {
    type: 'success',
    message: `Compra iniciada! Código do ingresso: ${code}. Status inicial: pendente (aguardando confirmação do gateway).`
  };
}

export function createPurchasesRouter(): Router {
  const router = Router();

  router.post(
    '/events/:eventId/purchase',
    requireParticipant,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const eventId = getParamEventId(req);
      const cardNumber = getStringField(req.body, 'cardNumber');

      try {
        const result = await createPurchase({
          eventId,
          buyerEmail: user.email,
          cardNumber,
          userId: user.id,
          channel: 'web'
        });

        res.redirect(
          302,
          `/my-tickets?purchased=${encodeURIComponent(result.code)}`
        );
      } catch (err) {
        if (err instanceof InvalidCardError) {
          const events = await listPublicEvents();
          res.status(400).send(
            renderStorefrontPage({
              events,
              user,
              flash: { type: 'error', message: err.message }
            })
          );
          return;
        }

        if (err instanceof SoldOutError) {
          const events = await listPublicEvents();
          res.status(409).send(
            renderStorefrontPage({
              events,
              user,
              flash: { type: 'error', message: err.message }
            })
          );
          return;
        }

        if (err instanceof EventNotAvailableError) {
          const events = await listPublicEvents();
          res.status(404).send(
            renderStorefrontPage({
              events,
              user,
              flash: { type: 'error', message: err.message }
            })
          );
          return;
        }

        throw err;
      }
    })
  );

  router.get(
    '/my-tickets',
    requireParticipant,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const tickets = await listUserTickets(user.id);

      res.status(200).send(
        renderMyTicketsPage({
          user,
          tickets,
          flash: getPurchasedFlash(req.query)
        })
      );
    })
  );

  return router;
}
