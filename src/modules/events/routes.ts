import { Router, type Request, type Response } from 'express';
import {
  asyncHandler,
  ConflictError,
  EventCancelledError,
  ValidationError
} from '../../shared/errors.js';
import { parseBrlToCents } from '../../shared/format.js';
import type { FlashMessage } from '../../shared/layout.js';
import {
  requireEventOwner,
  requireOrganizer
} from '../auth/middleware.js';
import { resolveManagementSections } from './extensions.js';
import {
  createEvent,
  type EventWithAvailability,
  getEventById,
  listOrganizerEvents,
  listPublicEvents,
  parseCapacityInput,
  publishEvent,
  updateEvent
} from './service.js';
import {
  type EventFormValues,
  renderEventManagementPage,
  renderNewEventPage,
  renderOrganizerEventsPage,
  renderStorefrontPage
} from './views.js';

function getStringField(body: unknown, key: string): string {
  if (typeof body !== 'object' || body === null) {
    return '';
  }
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
}

function extractEventFormValues(body: unknown): EventFormValues {
  return {
    name: getStringField(body, 'name'),
    startsAt: getStringField(body, 'startsAt'),
    location: getStringField(body, 'location'),
    capacity: getStringField(body, 'capacity'),
    price: getStringField(body, 'price')
  };
}

function flashFromQuery(query: Request['query']): FlashMessage | null {
  if (query.created === '1') {
    return {
      type: 'success',
      message: 'Evento criado em rascunho com sucesso.'
    };
  }
  if (query.updated === '1') {
    return {
      type: 'success',
      message: 'Evento atualizado com sucesso.'
    };
  }
  if (query.published === '1') {
    return {
      type: 'success',
      message: 'Evento publicado com sucesso. Agora ele está visível na vitrine.'
    };
  }
  if (query.cancelled === '1') {
    return {
      type: 'info',
      message: 'Evento cancelado de forma irreversível.'
    };
  }
  return null;
}

export interface RenderManagementResponseOptions {
  statusCode?: number;
  flash?: FlashMessage | null;
  editValues?: Partial<EventFormValues>;
  editError?: string | null;
  checkinMessage?: string | null;
  checkinOk?: boolean | null;
}

export async function renderEventManagementResponse(
  req: Request,
  res: Response,
  event: EventWithAvailability,
  options: RenderManagementResponseOptions = {}
): Promise<void> {
  const user = req.currentUser;
  if (!user) {
    res.redirect(302, '/login');
    return;
  }

  const sections = await resolveManagementSections({
    event,
    user,
    checkinMessage: options.checkinMessage ?? null,
    checkinOk: options.checkinOk ?? null
  });

  res.status(options.statusCode ?? 200).send(
    renderEventManagementPage(event, {
      user,
      flash: options.flash ?? null,
      editValues: options.editValues,
      editError: options.editError ?? null,
      dashboardHtml: sections.dashboardHtml,
      checkinHtml: sections.checkinHtml,
      cancellationHtml: sections.cancellationHtml
    })
  );
}

export function createEventsRouter(): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const events = await listPublicEvents();
      res.status(200).send(
        renderStorefrontPage({
          events,
          user: req.currentUser ?? null
        })
      );
    })
  );

  router.get(
    '/organizer/events',
    requireOrganizer,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const events = await listOrganizerEvents(user.id);
      res.status(200).send(
        renderOrganizerEventsPage({
          events,
          user
        })
      );
    })
  );

  router.get(
    '/organizer/events/new',
    requireOrganizer,
    (req: Request, res: Response) => {
      const user = req.currentUser!;
      res.status(200).send(
        renderNewEventPage({
          user
        })
      );
    }
  );

  router.post(
    '/organizer/events',
    requireOrganizer,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const values = extractEventFormValues(req.body);
      const parsedCapacity = parseCapacityInput(values.capacity);
      const parsedPriceCents = parseBrlToCents(values.price);

      try {
        const created = await createEvent(user.id, {
          name: values.name,
          startsAt: values.startsAt,
          location: values.location,
          capacity: parsedCapacity ?? Number.NaN,
          priceCents: parsedPriceCents ?? Number.NaN
        });

        res.redirect(
          302,
          `/organizer/events/${encodeURIComponent(created.id)}?created=1`
        );
      } catch (err) {
        if (err instanceof ValidationError) {
          res.status(400).send(
            renderNewEventPage({
              user,
              values,
              error: err.message
            })
          );
          return;
        }
        throw err;
      }
    })
  );

  router.get(
    '/organizer/events/:id',
    requireEventOwner,
    asyncHandler(async (req: Request, res: Response) => {
      const eventId = getParamId(req);
      const event = await getEventById(eventId);
      if (!event) {
        res.status(403).send('Evento não encontrado ou acesso negado');
        return;
      }

      await renderEventManagementResponse(req, res, event, {
        statusCode: 200,
        flash: flashFromQuery(req.query)
      });
    })
  );

  router.post(
    '/organizer/events/:id/edit',
    requireEventOwner,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const eventId = getParamId(req);
      const values = extractEventFormValues(req.body);
      const parsedCapacity = parseCapacityInput(values.capacity);
      const parsedPriceCents = parseBrlToCents(values.price);

      try {
        await updateEvent(eventId, user.id, {
          name: values.name,
          startsAt: values.startsAt,
          location: values.location,
          capacity: parsedCapacity ?? Number.NaN,
          priceCents: parsedPriceCents ?? Number.NaN
        });

        res.redirect(
          302,
          `/organizer/events/${encodeURIComponent(eventId)}?updated=1`
        );
      } catch (err) {
        if (err instanceof ValidationError) {
          const current = await getEventById(eventId);
          if (!current) {
            throw err;
          }
          await renderEventManagementResponse(req, res, current, {
            statusCode: 400,
            editValues: values,
            editError: err.message
          });
          return;
        }

        if (err instanceof EventCancelledError) {
          const current = await getEventById(eventId);
          if (!current) {
            throw err;
          }
          await renderEventManagementResponse(req, res, current, {
            statusCode: 409,
            flash: { type: 'error', message: err.message }
          });
          return;
        }

        throw err;
      }
    })
  );

  router.post(
    '/organizer/events/:id/publish',
    requireEventOwner,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const eventId = getParamId(req);

      try {
        await publishEvent(eventId, user.id);
        res.redirect(
          302,
          `/organizer/events/${encodeURIComponent(eventId)}?published=1`
        );
      } catch (err) {
        if (
          err instanceof EventCancelledError ||
          err instanceof ConflictError ||
          err instanceof ValidationError
        ) {
          const current = await getEventById(eventId);
          if (!current) {
            throw err;
          }
          await renderEventManagementResponse(req, res, current, {
            statusCode: err.statusCode,
            flash: { type: 'error', message: err.message }
          });
          return;
        }

        throw err;
      }
    })
  );

  return router;
}
