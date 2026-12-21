import cookieParser from 'cookie-parser';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response
} from 'express';
import { attachCurrentUser } from './modules/auth/middleware.js';
import { createAuthRouter } from './modules/auth/routes.js';
import {
  createCancellationRouter,
  registerCancellationExtension
} from './modules/cancellation/routes.js';
import {
  createCheckinRouter,
  registerCheckinExtensions
} from './modules/checkin/routes.js';
import { registerStorefrontPurchaseSlot } from './modules/events/extensions.js';
import { createEventsRouter } from './modules/events/routes.js';
import { createPartnerRouter } from './modules/partner/routes.js';
import { createPurchasesRouter } from './modules/purchases/routes.js';
import { renderStorefrontPurchaseSlot } from './modules/purchases/views.js';
import { AppError } from './shared/errors.js';
import { escapeHtml, renderLayout } from './shared/layout.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  // Partner API runs requirePartnerApiKey BEFORE body parsers so missing/invalid
  // X-Api-Key always returns 401 {"error":"unauthorized"}, even on malformed payloads.
  app.use('/api/partner', createPartnerRouter());

  app.use(cookieParser());
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use(attachCurrentUser);

  app.use(createAuthRouter());

  registerStorefrontPurchaseSlot(renderStorefrontPurchaseSlot);
  registerCheckinExtensions();
  registerCancellationExtension();

  app.use(createEventsRouter());
  app.use(createPurchasesRouter());
  app.use(createCheckinRouter());
  app.use(createCancellationRouter());

  app.use((req: Request, res: Response) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'not_found' });
      return;
    }

    res.status(404).send(
      renderLayout({
        title: 'Página não encontrada',
        user: req.currentUser ?? null,
        body: `
          <section class="card">
            <h1>Página não encontrada</h1>
            <p><a href="/">Voltar para a vitrine</a></p>
          </section>
        `
      })
    );
  });

  app.use(
    (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
      const isAppError = err instanceof AppError;
      const statusCode = isAppError ? err.statusCode : 500;
      const code = isAppError ? err.code : 'internal_error';
      const message =
        isAppError && err.expose
          ? err.message
          : 'Erro interno do servidor.';

      if (!isAppError || statusCode >= 500) {
        console.error('[catraca:error]', err);
      }

      if (req.path.startsWith('/api/')) {
        res.status(statusCode).json({ error: code });
        return;
      }

      res.status(statusCode).send(
        renderLayout({
          title: 'Erro',
          user: req.currentUser ?? null,
          body: `
            <section class="card">
              <h1>Erro ${statusCode}</h1>
              <p>${escapeHtml(message)}</p>
              <p><a href="/">Voltar para a vitrine</a></p>
            </section>
          `
        })
      );
    }
  );

  return app;
}
