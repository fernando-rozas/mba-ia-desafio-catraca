# Spec — F04: API de Parceiros

## Objetivo
Expor a API REST de parceiros seguindo estritamente o contrato fixo do brief, integrada ao middleware `X-Api-Key` (F01), listagem de eventos (F02) e motor de compras concorrente + gateway simulado (F03).

## Decisões Técnicas

### Roteamento e Autenticação (`src/modules/partner/routes.ts`)
- Router montado em `/api/partner`.
- **Ordem de middlewares**:
  1. `requirePartnerApiKey` (F01) executa **antes** de `express.json()` para garantir que requisições sem `X-Api-Key` ou com chave errada sempre retornem `401 {"error":"unauthorized"}`, mesmo com corpo inválido.
  2. `express.json()` seguido de error handler de JSON malformado retornando `422 {"error":"invalid_request"}`.

### Endpoints (Contrato Fixo)

1. **`GET /api/partner/events`**
   - Chama `listPublicEvents()` (F02) — somente eventos `status = 'published'` (nunca `draft` nem `cancelled`).
   - Retorna HTTP `200` com array JSON:
     ```json
     [
       {
         "id": "evt_...",
         "name": "Nome",
         "startsAt": "2026-12-05T21:00:00.000Z",
         "priceCents": 10000,
         "availableSeats": 2
       }
     ]
     ```

2. **`POST /api/partner/events/:eventId/purchases`**
   - Validação na ordem obrigatória após `X-Api-Key` (`401`):
     1. **Corpo inválido (`422 {"error":"invalid_request"}`)**: exige `buyerEmail` (string válida como e-mail, ex. `z.string().email()`) e `cardNumber` (string com exatamente 16 dígitos numéricos `/^\d{16}$/`).
     2. **Evento indisponível (`404 {"error":"event_not_available"}`)**: quando `createPurchase` lança `EventNotAvailableError` (evento inexistente, `draft` ou `cancelled`).
     3. **Sem vaga (`409 {"error":"sold_out"}`)**: quando `createPurchase` lança `SoldOutError`.
     4. **Sucesso (`202`)**: chama `createPurchase({ eventId, buyerEmail, cardNumber, userId: null, channel: 'partner' })` da F03 e retorna:
        ```json
        { "ticketId": "tkt_...", "code": "K7Q2M9XA", "status": "pending" }
        ```

3. **`GET /api/partner/tickets/:ticketId`**
   - Chama `getTicketById(ticketId)` (F03) — funciona para ingressos de **qualquer canal** (`web` ou `partner`).
   - Se não existir: HTTP `404` `{"error":"ticket_not_found"}`.
   - Se existir: HTTP `200`:
     ```json
     {
       "ticketId": "tkt_...",
       "code": "K7Q2M9XA",
       "eventId": "evt_...",
       "status": "confirmed",
       "checkedIn": false
     }
     ```
