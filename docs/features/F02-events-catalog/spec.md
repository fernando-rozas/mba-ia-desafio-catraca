# Spec — F02: Gestão de Eventos e Vitrine Pública

## Objetivo
Permitir que organizadores criem, listem, editem e publiquem seus próprios eventos com URL dedicada de gestão (R01–R05, R13) e expor a vitrine pública apenas com eventos publicados e não cancelados (R02).

## Decisões Técnicas

### Serviço de Eventos (`src/modules/events/service.ts`)
- `createEvent(organizerId, input)`:
  - Valida: `name` não vazio, `location` não vazio, `capacity` inteiro `>= 1`, `priceCents` inteiro `> 0`, `startsAt` válida e estritamente no futuro (`startsAt.getTime() > Date.now()`, R01).
  - Gera ID `evt_<8 hex chars>`.
  - Insere com `status = 'draft'` (R02).
- `listOrganizerEvents(organizerId)`: retorna apenas eventos onde `organizer_id = $1`, com `occupiedSeats` (`pending + confirmed`) e `availableSeats` (`status === 'cancelled' ? 0 : Math.max(0, capacity - occupiedSeats)`, R05).
- `getEventById(eventId)`: retorna evento + `occupiedSeats` + `availableSeats`.
- `listPublicEvents()`: retorna somente `status = 'published'` ordenados por `starts_at ASC`, incluindo `availableSeats` (R02, R05).
- `updateEvent(eventId, organizerId, input)`:
  - Executa dentro de transação com `SELECT * FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`.
  - Se `status === 'cancelled'`, rejeita com `EventCancelledError` (preparado para R11).
  - Valida todos os campos de R01 (incluindo `startsAt > NOW()`).
  - Calcula `occupiedSeats = COUNT(*) FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`.
  - Se `input.capacity < occupiedSeats`, rejeita com erro claro (`"A lotação não pode ser menor que as vagas ocupadas"` — R03).
  - Atualiza `name`, `starts_at`, `location`, `capacity`, `price_cents`, `updated_at = NOW()`. Não altera `tickets.price_paid_cents` de ingressos já emitidos (R03).
- `publishEvent(eventId, organizerId)`:
  - Transação `FOR UPDATE`: permite transição apenas de `draft` para `published` (rejeita se `cancelled`, R02/R11).

### Rotas e Telas (`src/modules/events/routes.ts` e `views.ts`)
- `GET /`: Vitrine pública (visitantes, participantes e organizadores). Lista apenas eventos `published` com nome, data/hora, local, preço formatado em BRL (`R$ X,XX`) e vagas disponíveis. Se `availableSeats === 0`, exibe `Ingressos esgotados` (R07). Inclui área/slot para formulário de compra (F03).
- `GET /organizer/events`: protegido por `requireOrganizer`. Lista apenas eventos do organizador logado + botão/link para criar novo evento.
- `GET /organizer/events/new`, `POST /organizer/events`: cria evento em rascunho e redireciona para `/organizer/events/:id` (em caso de erro de validação como data no passado, re-renderiza com HTTP `400` e mensagem de erro clara preservando campos).
- `GET /organizer/events/:id`: protegido por `requireEventOwner` (R04, R13). Página de gestão dedicada contendo:
  - Status do evento (`Rascunho`, `Publicado`, `Cancelado`)
  - Botão de Publicar (quando `draft`)
  - Formulário de edição (quando não `cancelled`)
  - Seções plugáveis para Painel (F05), Check-in (F05) e Cancelamento (F06)
- `POST /organizer/events/:id/edit`: protegido por `requireEventOwner`. Atualiza evento com validações R01/R03.
- `POST /organizer/events/:id/publish`: protegido por `requireEventOwner`. Publica evento `draft`.

### Interface de Extensão para Waves Posteriores
Para manter acoplamento limpo e facilitar a wave paralela (F04/F05) e Wave 5 (F06):
- `renderEventManagementPage(event, options)` aceita `dashboardHtml?`, `checkinHtml?`, `cancellationHtml?` (ou callbacks registrados), evitando duplicação de views.
