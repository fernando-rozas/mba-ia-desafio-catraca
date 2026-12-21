# Plan — F06: Cancelamento Irreversível de Evento e Estorno

1. Criar `src/modules/cancellation/service.ts` com `cancelEvent` transacional (`SELECT ... FOR UPDATE`, `confirmed -> refunded`, `pending -> cancelled`).
2. Criar `src/modules/cancellation/views.ts` e `src/modules/cancellation/routes.ts` (`POST /organizer/events/:id/cancel`, protegido por `requireEventOwner`).
3. Integrar o botão de cancelamento na página `/organizer/events/:id` (apenas para `published`) e confirmar que formulário de edição e botão de publicar são removidos e bloqueados no backend para eventos `cancelled`.
4. Registrar as rotas de cancelamento em `src/app.ts`.
5. Criar `tests/f06-event-cancellation.test.ts` validando todos os efeitos cross-feature:
   - saída da vitrine e bloqueio de edição/republicação (`XF-10`);
   - transição `confirmed -> refunded` e `pending -> cancelled` + permanência após resposta tardia do cartão `0003` (`XF-11`);
   - remoção de `GET /api/partner/events`, `404 event_not_available` em compra e status atualizado em `GET /api/partner/tickets/:id` (`XF-12`);
   - check-in retornando `Evento cancelado` e painel com `Confirmados 0`, `Pendentes 0`, `Check-ins 0`, `Vagas disponíveis 0`, `Receita R$ 0,00`, `Estornados 1` (`XF-13`).
6. Executar `./scripts/gates.sh` e confirmar toda a suíte verde.
