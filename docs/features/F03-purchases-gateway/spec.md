# Spec — F03: Motor de Compras, Concorrência e Gateway Simulado

## Objetivo
Implementar o núcleo transacional de compra de ingressos com garantia estrita de lotação sob concorrência (R07), gateway de pagamento simulado assíncrono (R06, R08), fluxo de compra na vitrine e tela "Meus ingressos" (R09).

## Decisões Técnicas

### Garantia de Lotação sob Concorrência (R07)
Em `src/modules/purchases/service.ts` (`createPurchase`):
1. Valida formato do cartão: exatamente 16 dígitos numéricos (`/^\d{16}$/`). Rejeita com `InvalidCardError` ANTES de abrir transação ou criar ingresso.
2. Abre transação PostgreSQL (`BEGIN`):
   - `SELECT id, capacity, status, price_cents FROM events WHERE id = $1 FOR UPDATE`
   - Se evento não encontrado ou `status !== 'published'`: `ROLLBACK` e lança `EventNotAvailableError`.
   - `SELECT COUNT(*)::int AS occupied FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`
   - Se `occupied >= capacity`: `ROLLBACK` e lança `SoldOutError`.
   - Gera `ticketId` (`tkt_<10 hex>`) e `code` único (8 caracteres alfanuméricos maiúsculos `[A-Z2-9]` sem ambiguidade, com retry em caso de colisão).
   - `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in, channel) VALUES (..., 'pending', event.price_cents, false, channel)`
   - `COMMIT`.
3. O lock `FOR UPDATE` na linha do evento serializa compras simultâneas no mesmo evento no PostgreSQL (sem bloquear eventos diferentes), garantindo matematicamente que `occupied <= capacity` sob qualquer nível de paralelismo.
4. Após `COMMIT`, agenda o pagamento no `SimulatedGateway` de forma **não bloqueante** e retorna `{ ticketId, code, status: 'pending', eventId, pricePaidCents }` imediatamente (R06).

### Gateway de Pagamento Simulado (`src/modules/purchases/gateway.ts`)
- Determinação do resultado e atraso pelos 4 últimos dígitos do cartão (16 dígitos):
  - `0001`: `confirmed`, atraso aleatório entre `GATEWAY_FAST_MIN_MS` (default `2000`) e `GATEWAY_FAST_MAX_MS` (default `5000`).
  - `0002`: `declined`, atraso entre `GATEWAY_FAST_MIN_MS` e `GATEWAY_FAST_MAX_MS`.
  - `0003`: `confirmed`, atraso entre `GATEWAY_SLOW_MIN_MS` (default `30000`) e `GATEWAY_SLOW_MAX_MS` (default `40000`).
  - `0004`: `declined`, atraso entre `GATEWAY_SLOW_MIN_MS` e `GATEWAY_SLOW_MAX_MS`.
  - Qualquer outro final: `declined`, atraso entre `GATEWAY_FAST_MIN_MS` e `GATEWAY_FAST_MAX_MS`.
- Callback assíncrono executa:
  ```sql
  UPDATE tickets
  SET status = $1, updated_at = NOW()
  WHERE id = $2 AND status = 'pending'
  ```
  Essa guarda `AND status = 'pending'` garante (junto com F06) que respostas tardias nunca sobrescrevem ingressos já `cancelled` ou `refunded`.
- Mantém `Set<NodeJS.Timeout>` para cancelamento limpo em teardown de testes/shutdown (`clearPendingGatewayTimers()`).

### Fluxo na Vitrine e "Meus ingressos" (`src/modules/purchases/routes.ts` e `views.ts`)
- Na vitrine (`/`):
  - Para cada evento publicado:
    - Se `availableSeats === 0`: exibe claramente `Ingressos esgotados` (R07) no lugar do formulário de compra.
    - Se `availableSeats > 0` e usuário é `participant`: exibe formulário de compra (campo `cardNumber`, botão `Comprar ingresso`) enviando `POST /events/:eventId/purchase`.
    - Se visitante: link "Entre ou cadastre-se para comprar".
- `POST /events/:eventId/purchase`: protegido por `requireParticipant`.
  - Se cartão inválido: renderiza vitrine/feedback com erro de validação (400/422) sem criar ingresso.
  - Se esgotado (`SoldOutError`): renderiza resposta clara exibindo `Ingressos esgotados` (409).
  - Se sucesso: redireciona para `/my-tickets?purchased=<code`> onde o ingresso já aparece como `pendente`.
- `GET /my-tickets`: protegido por `requireParticipant` (R09, XF-02).
  - Lista somente os ingressos do participante logado (`WHERE user_id = $1 ORDER BY created_at DESC`), exibindo: nome do evento, rótulo de status em português (`pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`) e o código único do ingresso (`code`).
- Exporta `getTicketById(ticketId)` para consumo pela F04 e F05.
