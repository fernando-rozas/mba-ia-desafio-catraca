# Spec — F05: Check-in e Painel do Evento

## Objetivo
Adicionar à página de gestão do evento (`/organizer/events/:id`) a operação de check-in conforme a ordem estrita de R10 e o painel de métricas consolidando vendas da vitrine e da API de parceiros conforme R12, protegidos por `requireEventOwner` (R13).

## Decisões Técnicas

### Serviço de Check-in (`src/modules/checkin/service.ts`)
- `performCheckin(eventId, organizerId, rawCode)`:
  - Normaliza `code = rawCode.trim().toUpperCase()`.
  - Abre transação PostgreSQL (`BEGIN`):
    - Busca evento com `SELECT id, status, organizer_id FROM events WHERE id = $1 FOR UPDATE`. (Propriedade já validada pelo middleware `requireEventOwner`, mas reforçada aqui.)
    - Busca ingresso pelo código com `SELECT id, event_id, status, checked_in FROM tickets WHERE UPPER(code) = $1 FOR UPDATE`.
    - Avalia **estritamente na ordem de R10**:
      1. Se `!ticket || ticket.event_id !== event.id` -> `ROLLBACK`, retorna `{ ok: false, message: 'Ingresso inválido para este evento' }`
      2. Se `event.status === 'cancelled'` -> `ROLLBACK`, retorna `{ ok: false, message: 'Evento cancelado' }`
      3. Se `ticket.status !== 'confirmed'` -> `ROLLBACK`, retorna `{ ok: false, message: 'Ingresso não confirmado' }`
      4. Se `ticket.checked_in === true` -> `ROLLBACK`, retorna `{ ok: false, message: 'Ingresso já utilizado' }`
      5. Caso contrário: `UPDATE tickets SET checked_in = TRUE, checked_in_at = NOW(), updated_at = NOW() WHERE id = $1`, `COMMIT`, retorna `{ ok: true, message: 'Entrada liberada' }`.

### Serviço de Painel (`src/modules/checkin/dashboard.ts`)
- `getEventDashboard(eventId)`:
  - Consulta única agregada em `events` + `tickets` (sem filtrar por canal, somando vitrine `web` e API `partner`):
    - `confirmed`: `COUNT(*) FILTER (WHERE status = 'confirmed')` (inclui `checked_in = true`)
    - `pending`: `COUNT(*) FILTER (WHERE status = 'pending')`
    - `checkins`: `COUNT(*) FILTER (WHERE status = 'confirmed' AND checked_in = TRUE)`
    - `refunded`: `COUNT(*) FILTER (WHERE status = 'refunded')`
    - `revenueCents`: `COALESCE(SUM(price_paid_cents) FILTER (WHERE status = 'confirmed'), 0)`
    - `availableSeats`: `event.status === 'cancelled' ? 0 : Math.max(0, event.capacity - (confirmed + pending))` (R05)
  - Formata receita com `formatBrl(revenueCents)` -> ex. `R$ 350,00`, `R$ 0,00`.

### Rotas e UI (`src/modules/checkin/routes.ts` e `views.ts`)
- `POST /organizer/events/:id/checkin`: protegido por `requireEventOwner` (R13). Executa `performCheckin` e renderiza/redireciona para `/organizer/events/:id` exibindo a mensagem exata do resultado em elemento visível (`data-testid="checkin-message"`).
- Integra-se à página `/organizer/events/:id` (F02) fornecendo:
  - Seção **Painel do evento** exibindo claramente rótulos e valores:
    - `Confirmados`
    - `Pendentes`
    - `Check-ins`
    - `Vagas disponíveis`
    - `Receita`
    - `Estornados`
  - Seção **Check-in** com formulário (`input name="code"`, botão `Fazer check-in`) e exibição clara do feedback.
- Registra provider de dashboard/check-in no módulo de eventos (`setManagementExtensions` ou import modular limpo) para que a página `/organizer/events/:id` sempre exiba o painel atualizado.
