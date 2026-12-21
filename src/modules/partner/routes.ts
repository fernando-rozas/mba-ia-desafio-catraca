import express, {
  Router,
  type NextFunction,
  type Request,
  type Response
} from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../shared/errors.js';
import { requirePartnerApiKey } from '../auth/middleware.js';
import { listPublicEvents } from '../events/service.js';
import {
  createPurchase,
  EventNotAvailableError,
  getTicketById,
  InvalidCardError,
  SoldOutError
} from '../purchases/service.js';

const partnerPurchaseBodySchema = z.object({
  buyerEmail: z.string().trim().email(),
  cardNumber: z.string().regex(/^\d{16}$/)
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function isJsonSyntaxError(err: unknown): boolean {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const status =
    'status' in err
      ? (err as { status?: unknown }).status
      : 'statusCode' in err
        ? (err as { statusCode?: unknown }).statusCode
        : undefined;
  return status === 400 && 'body' in err;
}

function getRouteParam(req: Request, name: string): string {
  const raw = req.params[name];
  return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
}

export function createPartnerRouter(): Router {
  const router = Router();

  // Enforce X-Api-Key BEFORE express.json() so missing/invalid keys always return 401
  router.use(requirePartnerApiKey);
  router.use(express.json());
  router.use(
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      if (isJsonSyntaxError(err)) {
        res.status(422).json({ error: 'invalid_request' });
        return;
      }
      next(err);
    }
  );

  router.get(
    '/events',
    asyncHandler(async (_req: Request, res: Response) => {
      const events = await listPublicEvents();
      const payload = events.map((event) => ({
        id: event.id,
        name: event.name,
        startsAt: event.startsAt.toISOString(),
        priceCents: event.priceCents,
        availableSeats: event.availableSeats
      }));

      res.status(200).json(payload);
    })
  );

  router.post(
    '/events/:eventId/purchases',
    asyncHandler(async (req: Request, res: Response) => {
      if (!isPlainObject(req.body)) {
        res.status(422).json({ error: 'invalid_request' });
        return;
      }

      const parsed = partnerPurchaseBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(422).json({ error: 'invalid_request' });
        return;
      }

      const eventId = getRouteParam(req, 'eventId');

      try {
        const result = await createPurchase({
          eventId,
          buyerEmail: parsed.data.buyerEmail,
          cardNumber: parsed.data.cardNumber,
          userId: null,
          channel: 'partner'
        });

        res.status(202).json({
          ticketId: result.ticketId,
          code: result.code,
          status: result.status
        });
      } catch (err) {
        if (err instanceof InvalidCardError) {
          res.status(422).json({ error: 'invalid_request' });
          return;
        }

        if (err instanceof EventNotAvailableError) {
          res.status(404).json({ error: 'event_not_available' });
          return;
        }

        if (err instanceof SoldOutError) {
          res.status(409).json({ error: 'sold_out' });
          return;
        }

        throw err;
      }
    })
  );

  router.get(
    '/tickets/:ticketId',
    asyncHandler(async (req: Request, res: Response) => {
      const ticketId = getRouteParam(req, 'ticketId');
      const ticket = await getTicketById(ticketId);

      if (!ticket) {
        res.status(404).json({ error: 'ticket_not_found' });
        return;
      }

      res.status(200).json({
        ticketId: ticket.ticketId,
        code: ticket.code,
        eventId: ticket.eventId,
        status: ticket.status,
        checkedIn: ticket.checkedIn
      });
    })
  );

  return router;
}
