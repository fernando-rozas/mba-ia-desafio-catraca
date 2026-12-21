import {
  formatBrl,
  formatDateTimeInputValue,
  formatDateTimePtBr
} from '../../shared/format.js';
import {
  escapeHtml,
  type FlashMessage,
  renderLayout
} from '../../shared/layout.js';
import {
  EVENT_STATUS_LABELS,
  type EventStatus,
  type SessionUser
} from '../../shared/types.js';
import {
  getStorefrontPurchaseSlot,
  type StorefrontPurchaseSlotRenderer
} from './extensions.js';
import type { EventWithAvailability } from './service.js';

export interface EventFormValues {
  name: string;
  startsAt: string;
  location: string;
  capacity: string;
  price: string;
}

export interface StorefrontPageOptions {
  events: EventWithAvailability[];
  user: SessionUser | null;
  flash?: FlashMessage | null;
  renderEventPurchaseSlot?: StorefrontPurchaseSlotRenderer | null;
}

export interface OrganizerEventsPageOptions {
  events: EventWithAvailability[];
  user: SessionUser;
  flash?: FlashMessage | null;
}

export interface NewEventPageOptions {
  user: SessionUser;
  values?: Partial<EventFormValues>;
  error?: string | null;
}

export interface EventManagementPageOptions {
  user: SessionUser;
  flash?: FlashMessage | null;
  editValues?: Partial<EventFormValues>;
  editError?: string | null;
  dashboardHtml?: string;
  checkinHtml?: string;
  cancellationHtml?: string;
}

export function formatPriceCentsForInput(priceCents: number): string {
  const safeCents = Math.max(0, Math.round(priceCents));
  const reais = Math.floor(safeCents / 100);
  const centavos = String(safeCents % 100).padStart(2, '0');
  return `${reais},${centavos}`;
}

function renderStatusBadge(status: EventStatus): string {
  const label = EVENT_STATUS_LABELS[status];
  return `<span class="badge badge-status-${status}">${escapeHtml(label)}</span>`;
}

export function renderStorefrontPage(options: StorefrontPageOptions): string {
  const { events, user, flash = null } = options;
  const purchaseSlotRenderer =
    options.renderEventPurchaseSlot !== undefined
      ? options.renderEventPurchaseSlot
      : getStorefrontPurchaseSlot();

  const content =
    events.length === 0
      ? `
        <section class="card">
          <p class="muted">Nenhum evento publicado no momento.</p>
        </section>
      `
      : events
          .map((event) => {
            const isSoldOut = event.availableSeats === 0;
            let actionAreaHtml = '';

            if (isSoldOut) {
              actionAreaHtml =
                '<p class="sold-out-label" data-testid="sold-out">Ingressos esgotados</p>';
            } else if (purchaseSlotRenderer) {
              actionAreaHtml = purchaseSlotRenderer({ event, user });
            } else if (!user) {
              actionAreaHtml =
                '<p class="muted"><a href="/login">Entre</a> ou <a href="/signup">cadastre-se</a> para comprar ingressos.</p>';
            }

            return `
              <article class="card event-card" data-event-id="${escapeHtml(event.id)}">
                <div class="event-card-header">
                  <h2>${escapeHtml(event.name)}</h2>
                  <span class="event-price">${escapeHtml(formatBrl(event.priceCents))}</span>
                </div>
                <dl class="event-meta">
                  <div>
                    <dt>Data e hora</dt>
                    <dd>${escapeHtml(formatDateTimePtBr(event.startsAt))}</dd>
                  </div>
                  <div>
                    <dt>Local</dt>
                    <dd>${escapeHtml(event.location)}</dd>
                  </div>
                  <div>
                    <dt>Vagas disponíveis</dt>
                    <dd data-testid="available-seats">${event.availableSeats}</dd>
                  </div>
                </dl>
                ${actionAreaHtml ? `<div class="event-action-slot">${actionAreaHtml}</div>` : ''}
              </article>
            `;
          })
          .join('\n');

  return renderLayout({
    title: 'Vitrine de Eventos',
    user,
    flash,
    body: `
      <div class="page-header">
        <div>
          <h1>Vitrine de Eventos</h1>
          <p class="muted">Confira os eventos abertos e garanta seu ingresso.</p>
        </div>
      </div>
      ${content}
    `
  });
}

export function renderOrganizerEventsPage(
  options: OrganizerEventsPageOptions
): string {
  const { events, user, flash = null } = options;

  const listHtml =
    events.length === 0
      ? `
        <section class="card">
          <p class="muted">Nenhum evento cadastrado ainda. Crie seu primeiro evento em rascunho.</p>
        </section>
      `
      : `
        <section class="card">
          <table>
            <thead>
              <tr>
                <th>Evento</th>
                <th>Status</th>
                <th>Data e hora</th>
                <th>Local</th>
                <th>Preço</th>
                <th>Vagas</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              ${events
                .map(
                  (event) => `
                <tr data-event-id="${escapeHtml(event.id)}">
                  <td>
                    <a href="/organizer/events/${encodeURIComponent(event.id)}"><strong>${escapeHtml(event.name)}</strong></a>
                  </td>
                  <td>${renderStatusBadge(event.status)}</td>
                  <td>${escapeHtml(formatDateTimePtBr(event.startsAt))}</td>
                  <td>${escapeHtml(event.location)}</td>
                  <td>${escapeHtml(formatBrl(event.priceCents))}</td>
                  <td>${event.availableSeats} / ${event.capacity}</td>
                  <td>
                    <a href="/organizer/events/${encodeURIComponent(event.id)}" class="btn btn-secondary">Gerenciar</a>
                  </td>
                </tr>
              `
                )
                .join('\n')}
            </tbody>
          </table>
        </section>
      `;

  return renderLayout({
    title: 'Meus Eventos',
    user,
    flash,
    body: `
      <div class="page-header">
        <div>
          <h1>Meus Eventos</h1>
          <p class="muted">Gerencie os eventos criados na sua conta de organizador.</p>
        </div>
        <a href="/organizer/events/new" class="btn">Novo evento</a>
      </div>
      ${listHtml}
    `
  });
}

export function renderNewEventPage(options: NewEventPageOptions): string {
  const { user, values = {}, error = null } = options;

  return renderLayout({
    title: 'Novo Evento',
    user,
    flash: error ? { type: 'error', message: error } : null,
    body: `
      <p><a href="/organizer/events">&larr; Voltar para Meus Eventos</a></p>
      <section class="card">
        <h1>Novo Evento</h1>
        <p class="muted">O evento será criado como rascunho e ficará oculto da vitrine até ser publicado.</p>
        <form method="POST" action="/organizer/events">
          <div class="form-group">
            <label for="name">Nome do evento</label>
            <input id="name" name="name" type="text" required value="${escapeHtml(values.name ?? '')}" />
          </div>
          <div class="form-group">
            <label for="startsAt">Data e hora de início (America/Sao_Paulo)</label>
            <input id="startsAt" name="startsAt" type="datetime-local" required value="${escapeHtml(values.startsAt ?? '')}" />
          </div>
          <div class="form-group">
            <label for="location">Local</label>
            <input id="location" name="location" type="text" required value="${escapeHtml(values.location ?? '')}" />
          </div>
          <div class="form-group">
            <label for="capacity">Lotação máxima</label>
            <input id="capacity" name="capacity" type="number" min="1" step="1" required value="${escapeHtml(values.capacity ?? '')}" />
          </div>
          <div class="form-group">
            <label for="price">Preço do ingresso (R$)</label>
            <input id="price" name="price" type="text" inputmode="decimal" placeholder="Ex: 100,00" required value="${escapeHtml(values.price ?? '')}" />
          </div>
          <button type="submit">Criar rascunho</button>
        </form>
      </section>
    `
  });
}

export function renderEventManagementPage(
  event: EventWithAvailability,
  options: EventManagementPageOptions
): string {
  const {
    user,
    flash = null,
    editValues,
    editError = null,
    dashboardHtml = '',
    checkinHtml = '',
    cancellationHtml = ''
  } = options;

  const formName = editValues?.name ?? event.name;
  const formStartsAt =
    editValues?.startsAt ?? formatDateTimeInputValue(event.startsAt);
  const formLocation = editValues?.location ?? event.location;
  const formCapacity = editValues?.capacity ?? String(event.capacity);
  const formPrice =
    editValues?.price ?? formatPriceCentsForInput(event.priceCents);

  const publishActionHtml =
    event.status === 'draft'
      ? `
        <form method="POST" action="/organizer/events/${encodeURIComponent(event.id)}/publish" class="inline-action-form">
          <button type="submit">Publicar evento</button>
        </form>
      `
      : '';

  const cancelledNoticeHtml =
    event.status === 'cancelled'
      ? `
        <div class="alert alert-error" role="status">
          Este evento foi cancelado de forma irreversível. Edição, publicação e novas vendas estão bloqueadas.
        </div>
      `
      : '';

  const editSectionHtml =
    event.status !== 'cancelled'
      ? `
        <section class="card">
          <h2>Editar evento</h2>
          ${editError ? `<div class="alert alert-error" role="alert">${escapeHtml(editError)}</div>` : ''}
          <form method="POST" action="/organizer/events/${encodeURIComponent(event.id)}/edit">
            <div class="form-group">
              <label for="name">Nome do evento</label>
              <input id="name" name="name" type="text" required value="${escapeHtml(formName)}" />
            </div>
            <div class="form-group">
              <label for="startsAt">Data e hora de início (America/Sao_Paulo)</label>
              <input id="startsAt" name="startsAt" type="datetime-local" required value="${escapeHtml(formStartsAt)}" />
            </div>
            <div class="form-group">
              <label for="location">Local</label>
              <input id="location" name="location" type="text" required value="${escapeHtml(formLocation)}" />
            </div>
            <div class="form-group">
              <label for="capacity">Lotação máxima</label>
              <input id="capacity" name="capacity" type="number" min="1" step="1" required value="${escapeHtml(formCapacity)}" />
            </div>
            <div class="form-group">
              <label for="price">Preço do ingresso (R$)</label>
              <input id="price" name="price" type="text" inputmode="decimal" placeholder="Ex: 100,00" required value="${escapeHtml(formPrice)}" />
            </div>
            <button type="submit">Salvar alterações</button>
          </form>
        </section>
      `
      : '';

  return renderLayout({
    title: 'Gestão do Evento',
    user,
    flash,
    body: `
      <p><a href="/organizer/events">&larr; Voltar para Meus Eventos</a></p>
      <section class="card">
        <div class="page-header">
          <div>
            <p class="eyebrow">Gestão do Evento</p>
            <h1>${escapeHtml(event.name)}</h1>
            <p class="muted">ID do evento: <code data-testid="event-id">${escapeHtml(event.id)}</code></p>
          </div>
          <div class="header-actions">
            ${renderStatusBadge(event.status)}
            ${publishActionHtml}
          </div>
        </div>
        ${cancelledNoticeHtml}
        <dl class="event-meta">
          <div>
            <dt>Data e hora</dt>
            <dd>${escapeHtml(formatDateTimePtBr(event.startsAt))}</dd>
          </div>
          <div>
            <dt>Local</dt>
            <dd>${escapeHtml(event.location)}</dd>
          </div>
          <div>
            <dt>Preço atual</dt>
            <dd>${escapeHtml(formatBrl(event.priceCents))}</dd>
          </div>
          <div>
            <dt>Lotação</dt>
            <dd>${event.capacity}</dd>
          </div>
          <div>
            <dt>Vagas ocupadas</dt>
            <dd>${event.occupiedSeats}</dd>
          </div>
          <div>
            <dt>Vagas disponíveis</dt>
            <dd>${event.availableSeats}</dd>
          </div>
        </dl>
      </section>
      ${dashboardHtml}
      ${checkinHtml}
      ${editSectionHtml}
      ${cancellationHtml}
    `
  });
}
