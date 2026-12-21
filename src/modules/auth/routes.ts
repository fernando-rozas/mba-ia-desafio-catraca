import { Router, type Request, type Response } from 'express';
import { asyncHandler, ValidationError } from '../../shared/errors.js';
import { escapeHtml, renderLayout } from '../../shared/layout.js';
import { authenticateUser, registerParticipant } from './service.js';
import { clearSessionCookie, setSessionCookie } from './session.js';

function getStringField(body: unknown, key: string): string {
  if (typeof body !== 'object' || body === null) {
    return '';
  }
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

function renderSignupForm(options: {
  name?: string;
  email?: string;
  error?: string;
}): string {
  const { name = '', email = '', error } = options;
  return renderLayout({
    title: 'Criar conta',
    user: null,
    flash: error ? { type: 'error', message: error } : null,
    body: `
      <section class="card form-card">
        <h1>Criar conta de participante</h1>
        <p class="muted">Cadastre-se para comprar ingressos e acompanhar seus pedidos.</p>
        <form method="POST" action="/signup">
          <div class="form-group">
            <label for="name">Nome</label>
            <input id="name" name="name" type="text" required value="${escapeHtml(name)}" autocomplete="name" />
          </div>
          <div class="form-group">
            <label for="email">E-mail</label>
            <input id="email" name="email" type="email" required value="${escapeHtml(email)}" autocomplete="email" />
          </div>
          <div class="form-group">
            <label for="password">Senha</label>
            <input id="password" name="password" type="password" required minlength="6" autocomplete="new-password" />
          </div>
          <button type="submit">Criar conta</button>
        </form>
        <p class="muted" style="margin-top: 16px;">Já tem conta? <a href="/login">Entrar</a></p>
      </section>
    `
  });
}

function renderLoginForm(options: { email?: string; error?: string }): string {
  const { email = '', error } = options;
  return renderLayout({
    title: 'Entrar',
    user: null,
    flash: error ? { type: 'error', message: error } : null,
    body: `
      <section class="card form-card">
        <h1>Entrar</h1>
        <form method="POST" action="/login">
          <div class="form-group">
            <label for="email">E-mail</label>
            <input id="email" name="email" type="email" required value="${escapeHtml(email)}" autocomplete="email" />
          </div>
          <div class="form-group">
            <label for="password">Senha</label>
            <input id="password" name="password" type="password" required autocomplete="current-password" />
          </div>
          <button type="submit">Entrar</button>
        </form>
        <p class="muted" style="margin-top: 16px;">Ainda não tem conta? <a href="/signup">Criar conta de participante</a></p>
      </section>
    `
  });
}

export function createAuthRouter(): Router {
  const router = Router();

  router.get('/signup', (req: Request, res: Response) => {
    if (req.currentUser) {
      res.redirect(
        302,
        req.currentUser.role === 'organizer' ? '/organizer/events' : '/'
      );
      return;
    }

    res.status(200).send(renderSignupForm({}));
  });

  router.post(
    '/signup',
    asyncHandler(async (req: Request, res: Response) => {
      const name = getStringField(req.body, 'name');
      const email = getStringField(req.body, 'email');
      const password = getStringField(req.body, 'password');

      try {
        const user = await registerParticipant({ name, email, password });
        setSessionCookie(res, { userId: user.id, role: user.role });
        res.redirect(302, '/');
      } catch (err) {
        if (err instanceof ValidationError) {
          res.status(400).send(
            renderSignupForm({
              name,
              email,
              error: err.message
            })
          );
          return;
        }
        throw err;
      }
    })
  );

  router.get('/login', (req: Request, res: Response) => {
    if (req.currentUser) {
      res.redirect(
        302,
        req.currentUser.role === 'organizer' ? '/organizer/events' : '/'
      );
      return;
    }

    res.status(200).send(renderLoginForm({}));
  });

  router.post(
    '/login',
    asyncHandler(async (req: Request, res: Response) => {
      const email = getStringField(req.body, 'email');
      const password = getStringField(req.body, 'password');

      const user = await authenticateUser(email, password);
      if (!user) {
        res.status(401).send(
          renderLoginForm({
            email,
            error: 'E-mail ou senha inválidos.'
          })
        );
        return;
      }

      setSessionCookie(res, { userId: user.id, role: user.role });
      res.redirect(302, user.role === 'organizer' ? '/organizer/events' : '/');
    })
  );

  router.post('/logout', (_req: Request, res: Response) => {
    clearSessionCookie(res);
    res.redirect(302, '/');
  });

  return router;
}
