import type { EventWithAvailability } from '../events/service.js';

export function renderCancellationSection(
  event: Pick<EventWithAvailability, 'id' | 'status'>
): string {
  if (event.status === 'published') {
    return `
      <section class="card" aria-labelledby="event-cancellation-heading" data-testid="cancellation-section">
        <h2 id="event-cancellation-heading">Cancelar evento</h2>
        <p class="muted">
          O cancelamento é irreversível. O evento será removido da vitrine e da API de parceiros, ingressos confirmados serão estornados e ingressos pendentes serão cancelados.
        </p>
        <form method="POST" action="/organizer/events/${encodeURIComponent(event.id)}/cancel">
          <button type="submit" class="btn-danger" data-testid="cancel-event-button">Cancelar evento</button>
        </form>
      </section>
    `;
  }

  if (event.status === 'cancelled') {
    return `
      <section class="card" aria-labelledby="event-cancellation-heading" data-testid="cancellation-section">
        <h2 id="event-cancellation-heading">Evento cancelado</h2>
        <p class="muted" data-testid="cancelled-irreversible-notice">
          Este evento foi cancelado irreversivelmente. Não é possível editar, republicar ou vender ingressos.
        </p>
      </section>
    `;
  }

  return '';
}
