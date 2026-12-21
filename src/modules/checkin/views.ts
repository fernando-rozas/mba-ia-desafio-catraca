import { escapeHtml } from '../../shared/layout.js';
import type { EventWithAvailability } from '../events/service.js';
import type { EventDashboardMetrics } from './dashboard.js';

export interface CheckinFeedback {
  ok: boolean;
  message: string;
}

export function renderEventDashboardSection(
  metrics: EventDashboardMetrics
): string {
  return `
    <section class="card" aria-labelledby="event-dashboard-heading" data-testid="event-dashboard">
      <h2 id="event-dashboard-heading">Painel do evento</h2>
      <dl class="dashboard-grid">
        <div class="dashboard-metric">
          <dt>Confirmados</dt>
          <dd class="dashboard-value" data-testid="dashboard-confirmed">${metrics.confirmed}</dd>
        </div>
        <div class="dashboard-metric">
          <dt>Pendentes</dt>
          <dd class="dashboard-value" data-testid="dashboard-pending">${metrics.pending}</dd>
        </div>
        <div class="dashboard-metric">
          <dt>Check-ins</dt>
          <dd class="dashboard-value" data-testid="dashboard-checkins">${metrics.checkins}</dd>
        </div>
        <div class="dashboard-metric">
          <dt>Vagas disponíveis</dt>
          <dd class="dashboard-value" data-testid="dashboard-available">${metrics.availableSeats}</dd>
        </div>
        <div class="dashboard-metric">
          <dt>Receita</dt>
          <dd class="dashboard-value" data-testid="dashboard-revenue">${escapeHtml(metrics.revenueFormatted)}</dd>
        </div>
        <div class="dashboard-metric">
          <dt>Estornados</dt>
          <dd class="dashboard-value" data-testid="dashboard-refunded">${metrics.refunded}</dd>
        </div>
      </dl>
    </section>
  `;
}

export function renderCheckinSection(
  event: Pick<EventWithAvailability, 'id' | 'status'>,
  feedback?: CheckinFeedback | null
): string {
  const feedbackHtml = feedback
    ? `<div class="alert ${feedback.ok ? 'alert-success' : 'alert-error'}" role="status" data-testid="checkin-message">${escapeHtml(feedback.message)}</div>`
    : '';

  return `
    <section class="card" aria-labelledby="event-checkin-heading" data-testid="checkin-section">
      <h2 id="event-checkin-heading">Check-in</h2>
      ${feedbackHtml}
      <form method="POST" action="/organizer/events/${encodeURIComponent(event.id)}/checkin" class="checkin-form">
        <div class="form-group checkin-form-field">
          <label for="checkin-code">Código do ingresso</label>
          <input id="checkin-code" name="code" type="text" autocomplete="off" placeholder="Ex: AB12CD34" required />
        </div>
        <button type="submit">Validar check-in</button>
      </form>
    </section>
  `;
}
