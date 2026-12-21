# Plan — F01: Plataforma, Banco de Dados, Auth e Controle de Acesso

1. Criar `src/config.ts` lendo variáveis de ambiente com defaults seguros do modo simulado (sem chaves externas).
2. Criar `src/db/pool.ts`, `src/db/migrations/001_initial.sql`, `src/db/migrate.ts` e `src/db/seed.ts` (idempotentes e executáveis via CLI e via código).
3. Criar utilitários em `src/shared/types.ts`, `src/shared/errors.ts`, `src/shared/format.ts` e `src/shared/layout.ts`.
4. Implementar `src/modules/auth/session.ts`, `src/modules/auth/service.ts`, `src/modules/auth/middleware.ts` e `src/modules/auth/routes.ts`.
5. Implementar `src/app.ts` (com `/health`, `/` placeholder de vitrine inicial, rotas de auth e proteção `/organizer/*`) e `src/server.ts`.
6. Criar `tests/helpers/db.ts` e `tests/f01-auth-access.test.ts` cobrindo migrations, seed idempotente, cadastro/login/logout, bloqueio de acesso (R13) e `requirePartnerApiKey`.
7. Executar `./scripts/gates.sh` e validar subida com `./scripts/up.sh`.
