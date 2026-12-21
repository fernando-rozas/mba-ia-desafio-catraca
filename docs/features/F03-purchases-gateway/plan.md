# Plan — F03: Motor de Compras, Concorrência e Gateway Simulado

1. Criar `src/modules/purchases/gateway.ts` implementando a tabela de cartões (`0001`–`0004` e outros), atrasos configuráveis com defaults reais do brief (2–5s / 30–40s) e atualização condicional `WHERE id = $1 AND status = 'pending'`.
2. Criar `src/modules/purchases/service.ts` com `createPurchase` (lock `SELECT ... FOR UPDATE`), geração de código único, snapshot de `price_paid_cents`, `listUserTickets` e `getTicketById`.
3. Criar `src/modules/purchases/views.ts` e `src/modules/purchases/routes.ts` para `POST /events/:eventId/purchase` e `GET /my-tickets` e integrar o botão/formulário de compra e aviso `Ingressos esgotados` na vitrine (`src/modules/events/views.ts`).
4. Registrar as rotas de compra em `src/app.ts` e link "Meus ingressos" na navegação de participante.
5. Criar `tests/f03-purchases-gateway.test.ts` testando:
   - compra pendente imediata + confirmação `0001` + recusa `0002`/`0004`/outro liberando vaga;
   - validação de cartão fora de 16 dígitos;
   - `Ingressos esgotados` na vitrine e bloqueio de redução de lotação abaixo de vagas ocupadas (`XF-03`);
   - snapshot de preço após alteração na F02 (`XF-03`);
   - isolamento de "Meus ingressos" por participante (`XF-02`);
   - teste de rajada concorrente: 30 chamadas simultâneas de `createPurchase` em evento de lotação 5 (em 2 rodadas distintas) resultando em exatamente 5 sucessos e 25 `SoldOutError` (R07).
6. Executar `./scripts/gates.sh` e verificar tudo verde.
