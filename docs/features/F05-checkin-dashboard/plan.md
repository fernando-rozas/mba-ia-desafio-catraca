# Plan — F05: Check-in e Painel do Evento

1. Criar `src/modules/checkin/service.ts` com `performCheckin` aplicando lock transacional e a ordem exata das 5 condições de R10.
2. Criar `src/modules/checkin/dashboard.ts` com `getEventDashboard` calculando todos os 6 indicadores de R12 (incluindo receita por `price_paid_cents` histórico e vagas conforme R05).
3. Criar `src/modules/checkin/views.ts` e `src/modules/checkin/routes.ts` para `POST /organizer/events/:id/checkin` (protegido por `requireEventOwner`) e plugar Painel + Check-in na página de gestão `/organizer/events/:id` (F02).
4. Registrar as rotas de check-in em `src/app.ts`.
5. Criar `tests/f05-checkin-dashboard.test.ts` testando:
   - todas as 5 situações de R10 e sua precedência (inclusive código de outro evento e evento cancelado);
   - painel com vendas mistas (vitrine + canal parceiro), alteração de preço entre compras (`R$ 100` + `R$ 100` + `R$ 150` = `R$ 350,00`), check-ins e estornados (`XF-08`, `XF-09`);
   - bloqueio de acesso a check-in e painel por Organizador B, participante e visitante (`XF-07`).
6. Rodar `./scripts/gates.sh` e confirmar tudo verde.
