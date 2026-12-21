import { Router, type Request, type Response } from 'express';
import { asyncHandler, ConflictError } from '../../shared/errors.js';
import { requireEventOwner } from '../auth/middleware.js';
import { registerManagementExtension } from '../events/extensions.js';
import { renderEventManagementResponse } from '../events/routes.js';
import { getEventById } from '../events/service.js';
import { cancelEvent, InvalidEventStateError } from './service.js';
import { renderCancellationSection } from './views.js';

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
}

export function registerCancellationExtension(): void {
  registerManagementExtension('cancellation', (ctx) =>
    renderCancellationSection(ctx.event)
  );
}

export function createCancellationRouter(): Router {
  const router = Router();

  router.post(
    '/organizer/events/:id/cancel',
    requireEventOwner,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.currentUser!;
      const eventId = getParamId(req);

      try {
        await cancelEvent(eventId, user.id);
        res.redirect(
          302,
          `/organizer/events/${encodeURIComponent(eventId)}?cancelled=1`
        );
      } catch (err) {
        if (
          err instanceof InvalidEventStateError ||
          err instanceof ConflictError
        ) {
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

  return router;
}
