# Plan — F02: Gestão de Eventos e Vitrine Pública

1. Criar `src/modules/events/service.ts` com criação, listagem por organizador, listagem pública, consulta por ID com cálculo de `occupiedSeats`/`availableSeats`, edição com lock `FOR UPDATE` (R01, R03) e publicação (R02).
2. Criar `src/modules/events/views.ts` para vitrine pública (`/`), lista do organizador (`/organizer/events`), formulário de novo evento e página dedicada de gestão (`/organizer/events/:id`, R04) com slots limpos para F05 e F06.
3. Criar `src/modules/events/routes.ts` aplicando `requireOrganizer` e `requireEventOwner` da F01 (R13) e registrar em `src/app.ts`.
4. Criar `tests/f02-events-catalog.test.ts` validando R01, R02, R03, R04, R05, R13 e critério cross-feature `XF-01`.
5. Rodar `./scripts/gates.sh` e confirmar que todos os testes (F01 + F02) passam.
