import { Router, type Request, type Response } from 'express';
import { asyncHandler, NotFoundError } from '../../shared/errors.js';
import { requireEventOwner } from '../auth/middleware.js';
import { registerManagementExtension } from '../events/extensions.js';
import { renderEventManagementResponse } from '../events/routes.js';
import { getEventById } from '../events/service.js';
import { getEventDashboard } from './dashboard.js';
import { performCheckin } from './service.js';
import {
  renderCheckinSection,
  renderEventDashboardSection
} from './views.js';

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
}

function getStringField(body: unknown, key: string): string {
  if (typeof body !== 'object' || body === null) {
    return '';
  }
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

export function registerCheckinExtensions(): void {
  registerManagementExtension('dashboard', async (ctx) => {
    const metrics = await getEventDashboard(ctx.event.id);
    return renderEventDashboardSection(metrics);
  });

  registerManagementExtension('checkin', (ctx) => {
    const feedback = ctx.checkinMessage
      ? {
          ok: Boolean(ctx.checkinOk),
          message: ctx.checkinMessage
        }
      : null;
    return renderCheckinSection(ctx.event, feedback);
  });
}

export function createCheckinRouter(): Router {
  const router = Router();

  router.post(
    '/organizer/events/:id/checkin',
    requireEventOwner,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const eventId = getParamId(req);
      const rawCode = getStringField(req.body, 'code');

      const result = await performCheckin(eventId, user.id, rawCode);

      const event = await getEventById(eventId);
      if (!event) {
        throw new NotFoundError('Evento não encontrado');
      }

      await renderEventManagementResponse(req, res, event, {
        statusCode: 200,
        checkinMessage: result.message,
        checkinOk: result.ok
      });
    })
  );

  return router;
}
