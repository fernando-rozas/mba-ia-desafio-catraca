# Spec — F01: Plataforma, Banco de Dados, Auth e Controle de Acesso

## Objetivo
Estabelecer a fundação técnica da Catraca: schema PostgreSQL versionado por migrations, seed idempotente, autenticação por sessão com cookies assinados/HMAC, middlewares de autorização por perfil/propriedade (R13) e autenticação da API de parceiros (`X-Api-Key`).

## Decisões Técnicas

### Banco de Dados (`src/db/`)
- **Schema inicial (`001_initial.sql`)**:
  - `schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  - `users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('participant', 'organizer')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  - `events (id TEXT PRIMARY KEY, organizer_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, starts_at TIMESTAMPTZ NOT NULL, location TEXT NOT NULL, capacity INTEGER NOT NULL CHECK (capacity >= 1), price_cents INTEGER NOT NULL CHECK (price_cents > 0), status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  - `tickets (id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id), user_id TEXT REFERENCES users(id), buyer_email TEXT NOT NULL, code TEXT NOT NULL UNIQUE, status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')), price_paid_cents INTEGER NOT NULL CHECK (price_paid_cents > 0), checked_in BOOLEAN NOT NULL DEFAULT FALSE, checked_in_at TIMESTAMPTZ, channel TEXT NOT NULL CHECK (channel IN ('web', 'partner')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  - Índices: `idx_events_organizer_id`, `idx_events_status`, `idx_tickets_event_status`, `idx_tickets_user_id`.
- **Pool (`src/db/pool.ts`)**: `pg.Pool` com `max: 50`, `connectionTimeoutMillis: 15000`, `idleTimeoutMillis: 30000` (suporta rajadas de 30+ compras simultâneas sem esgotar o pool).
- **Seed idempotente (`src/db/seed.ts`)**: usa `INSERT ... ON CONFLICT (email) DO NOTHING` para criar:
  - `usr_org_a`: `Organizador A` / `org-a@catraca.local` / `OrganizadorA123!` (`organizer`)
  - `usr_org_b`: `Organizador B` / `org-b@catraca.local` / `OrganizadorB123!` (`organizer`)
  - `usr_part_1`: `Participante Seed` / `participante@catraca.local` / `Participante123!` (`participant`)

### Autenticação e Sessão (`src/modules/auth/`)
- Senhas armazenadas com `bcryptjs` (salt rounds 10).
- Sessão em cookie `catraca_session` (`HttpOnly`, `SameSite=Lax`, assinado via HMAC-SHA256 com `SESSION_SECRET` usando `crypto.timingSafeEqual`). Payload: `{ userId, role }`. Carregamento do usuário atual em `res.locals.user` / `req.user` a cada requisição verificando existência no banco.
- Rotas Web:
  - `GET /signup`, `POST /signup`: cria exclusivamente conta `participant` (nome, e-mail único, senha >= 6 chars), inicia sessão e redireciona para `/`.
  - `GET /login`, `POST /login`: autentica `participant` ou `organizer`. Organizador redireciona para `/organizer/events`; participante redireciona para `/`.
  - `POST /logout`: limpa cookie e redireciona para `/`.
  - `GET /health`: retorna `200 {"status":"ok"}`.

### Middlewares de Controle de Acesso (`src/modules/auth/middleware.ts`)
- `attachCurrentUser`: decodifica cookie assinado e carrega `req.currentUser` do banco.
- `requireParticipant`: exige `req.currentUser?.role === 'participant'`; se não autenticado, redireciona para `/login`; se for organizador, retorna `403`.
- `requireOrganizer`: exige `req.currentUser?.role === 'organizer'`; se visitante, redireciona para `/login`; se participante, retorna `403` com página limpa sem dados de organizador (R13).
- `requireEventOwner`: sobre `requireOrganizer`, verifica `SELECT id, organizer_id FROM events WHERE id = $1`. Se evento não existe ou `organizer_id !== req.currentUser.id`, retorna `403` (ou `404`) com página genérica `"Evento não encontrado ou acesso negado"` sem incluir nome, números ou ingressos do evento (R13).
- `requirePartnerApiKey`: compara `req.header('X-Api-Key')` com `config.partnerApiKey` em tempo constante; se ausente ou incorreta, responde `401` `{"error":"unauthorized"}`.

### Layout e Utilitários Compartilhados (`src/shared/`)
- `layout.ts`: HTML5 limpo, escape contra XSS (`escapeHtml`), CSS embutido claro e legível, barra de navegação contextual por perfil.
- `format.ts`: `formatBrl(cents)` -> `R$ 350,00` (usando vírgula decimal e separador de milhar padrão pt-BR sem espaços invisíveis inconsistentes: `R$ 350,00`, `R$ 0,00`, `R$ 100,00`), `parseBrlToCents(raw)` e `formatDateTimePtBr(date)`.
- `errors.ts` e `types.ts`: tipos de domínio e erros HTTP padronizados.
