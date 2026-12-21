# Spec — F06: Cancelamento Irreversível de Evento e Estorno

## Objetivo
Implementar o cancelamento irreversível de eventos publicados (R11) com estorno/cancelamento atômico de ingressos em até 10 segundos, blindagem contra respostas tardias do gateway e total consistência com vitrine (F02), compras/gateway (F03), API de parceiros (F04), check-in e painel (F05).

## Decisões Técnicas

### Serviço de Cancelamento (`src/modules/cancellation/service.ts`)
- `cancelEvent(eventId, organizerId)`:
  - Abre transação PostgreSQL (`BEGIN`):
    1. `SELECT id, status, organizer_id FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`
    2. Se não encontrado: `ROLLBACK`, lança `NotFoundError`.
    3. Se `status !== 'published'`: `ROLLBACK`, lança `InvalidEventStateError` (apenas evento publicado pode ser cancelado; rascunho não é cancelável e cancelado é irreversível).
    4. `UPDATE events SET status = 'cancelled', updated_at = NOW() WHERE id = $1`
    5. `UPDATE tickets SET status = 'refunded', updated_at = NOW() WHERE event_id = $1 AND status = 'confirmed'`
    6. `UPDATE tickets SET status = 'cancelled', updated_at = NOW() WHERE event_id = $1 AND status = 'pending'`
    7. `COMMIT`.
  - Tempo de execução: poucos milissegundos (muito abaixo do limite de 10 segundos de R11).

### Garantias Cross-Feature
- **Contra compras concorrentes**: o lock `FOR UPDATE` na linha do evento impede que `createPurchase` (F03) insira um ingresso `pending` simultaneamente ao cancelamento.
- **Contra callbacks tardios do gateway (cartão `0003` / `0004`)**:
  - Como `cancelEvent` já atualizou `pending -> cancelled` na transação, quando o timer do `SimulatedGateway` (F03) dispara 30–40s depois e executa `UPDATE tickets SET status = $1 WHERE id = $2 AND status = 'pending'`, 0 linhas são afetadas — o ingresso permanece `cancelled` indefinidamente!
- **Vitrine & Edição (F02)**:
  - `listPublicEvents()` filtra `status = 'published'`, logo o evento sai imediatamente da vitrine.
  - A página `/organizer/events/:id` oculta o formulário de edição e o botão de publicar quando `event.status === 'cancelled'`, exibindo aviso de evento cancelado irreversivelmente.
  - As rotas `POST /organizer/events/:id/edit` e `POST /organizer/events/:id/publish` rejeitam eventos cancelados (`409` / `400`).
- **API de Parceiros (F04)**:
  - `GET /api/partner/events` omite eventos cancelados.
  - `POST /api/partner/events/:id/purchases` retorna `404 {"error":"event_not_available"}`.
  - `GET /api/partner/tickets/:id` retorna `refunded` para os anteriormente confirmados e `cancelled` para os anteriormente pendentes.
- **Check-in e Painel (F05)**:
  - Check-in para código de evento cancelado retorna `Evento cancelado` (R10 item 2).
  - Painel exibe `Confirmados = 0`, `Pendentes = 0`, `Check-ins = 0`, `Vagas disponíveis = 0`, `Receita = R$ 0,00` e `Estornados = N` (R05, R12).

### Rotas e UI (`src/modules/cancellation/routes.ts` e `views.ts`)
- `POST /organizer/events/:id/cancel`: protegido por `requireEventOwner` (R13). Executa `cancelEvent` e redireciona para `/organizer/events/:id` exibindo confirmação de cancelamento.
- Botão "Cancelar evento" visível na página `/organizer/events/:id` exclusivamente quando `event.status === 'published'`.
