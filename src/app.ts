import cookieParser from 'cookie-parser';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response
} from 'express';
import {
  attachCurrentUser,
  requireEventOwner,
  requireOrganizer,
  requirePartnerApiKey
} from './modules/auth/middleware.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { AppError } from './shared/errors.js';
import { escapeHtml, renderLayout } from './shared/layout.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(cookieParser());
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use(attachCurrentUser);

  app.use(createAuthRouter());

  // Protect partner API namespace at the platform boundary (endpoints added in F04)
  app.use('/api/partner', requirePartnerApiKey);

  // Initial public storefront placeholder (expanded in F02/F03)
  app.get('/', (req: Request, res: Response) => {
    res.status(200).send(
      renderLayout({
        title: 'Vitrine de Eventos',
        user: req.currentUser ?? null,
        body: `
          <section class="card">
            <h1>Vitrine de Eventos</h1>
            <p class="muted">Nenhum evento publicado no momento.</p>
          </section>
        `
      })
    );
  });

  // Initial organizer routes protected by F01 access control middlewares (expanded in F02/F05/F06)
  app.get(
    '/organizer/events',
    requireOrganizer,
    (req: Request, res: Response) => {
      res.status(200).send(
        renderLayout({
          title: 'Meus Eventos',
          user: req.currentUser ?? null,
          body: `
            <section class="card">
              <h1>Área do Organizador — Meus Eventos</h1>
              <p class="muted">Nenhum evento cadastrado ainda.</p>
            </section>
          `
        })
      );
    }
  );

  app.get(
    '/organizer/events/:id',
    requireEventOwner,
    (req: Request, res: Response) => {
      const rawId = req.params.id;
      const eventId = Array.isArray(rawId) ? (rawId[0] ?? '') : (rawId ?? '');
      res.status(200).send(
        renderLayout({
          title: 'Gestão do Evento',
          user: req.currentUser ?? null,
          body: `
            <section class="card">
              <h1>Gestão do Evento</h1>
              <p class="muted">Evento: ${escapeHtml(eventId)}</p>
            </section>
          `
        })
      );
    }
  );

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
