import { formatBrl, formatDateTimePtBr } from '../../shared/format.js';
import {
  escapeHtml,
  type FlashMessage,
  renderLayout
} from '../../shared/layout.js';
import {
  type SessionUser,
  TICKET_STATUS_LABELS,
  type TicketStatus
} from '../../shared/types.js';
import type { StorefrontPurchaseSlotContext } from '../events/extensions.js';
import type { UserTicketSummary } from './service.js';

export interface MyTicketsPageOptions {
  user: SessionUser;
  tickets: UserTicketSummary[];
  flash?: FlashMessage | null;
}

function renderTicketStatusBadge(status: TicketStatus): string {
  const label = TICKET_STATUS_LABELS[status];
  return `<span class="badge badge-ticket-${status}" data-testid="ticket-status" data-ticket-status="${status}">${escapeHtml(label)}</span>`;
}

export function renderStorefrontPurchaseSlot({
  event,
  user
}: StorefrontPurchaseSlotContext): string {
  if (event.availableSeats <= 0) {
    return '<p class="sold-out-label" data-testid="sold-out">Ingressos esgotados</p>';
  }

  if (!user) {
    return '<p class="muted"><a href="/login">Entre</a> ou <a href="/signup">cadastre-se</a> para comprar ingressos.</p>';
  }

  if (user.role !== 'participant') {
    return '<p class="muted">A compra de ingressos está disponível apenas para contas de participante.</p>';
  }

  const inputId = `cardNumber-${event.id}`;

  return `
    <form method="POST" action="/events/${encodeURIComponent(event.id)}/purchase" class="purchase-form" data-testid="purchase-form">
      <div class="purchase-form-field">
        <label for="${escapeHtml(inputId)}">Cartão de crédito (16 dígitos)</label>
        <input
          id="${escapeHtml(inputId)}"
          name="cardNumber"
          type="text"
          inputmode="numeric"
          placeholder="4000000000000001"
          required
        />
      </div>
      <button type="submit">Comprar ingresso</button>
    </form>
  `;
}

export function renderMyTicketsPage(options: MyTicketsPageOptions): string {
  const { user, tickets, flash = null } = options;

  const content =
    tickets.length === 0
      ? `
        <section class="card">
          <p class="muted">Você ainda não comprou nenhum ingresso. <a href="/">Explore a vitrine de eventos</a>.</p>
        </section>
      `
      : `
        <section class="card">
          <table>
            <thead>
              <tr>
                <th>Evento</th>
                <th>Data e hora</th>
                <th>Código</th>
                <th>Status</th>
                <th>Valor pago</th>
              </tr>
            </thead>
            <tbody>
              ${tickets
                .map(
                  (ticket) => `
                <tr data-testid="ticket-row" data-ticket-id="${escapeHtml(ticket.ticketId)}">
                  <td>
                    <strong>${escapeHtml(ticket.eventName)}</strong>
                    <div class="muted">${escapeHtml(ticket.eventLocation)}</div>
                  </td>
                  <td>${escapeHtml(formatDateTimePtBr(ticket.eventStartsAt))}</td>
                  <td><code data-testid="ticket-code">${escapeHtml(ticket.code)}</code></td>
                  <td>${renderTicketStatusBadge(ticket.status)}</td>
                  <td>${escapeHtml(formatBrl(ticket.pricePaidCents))}</td>
                </tr>
              `
                )
                .join('\n')}
            </tbody>
          </table>
        </section>
      `;

  return renderLayout({
    title: 'Meus ingressos',
    user,
    flash,
    body: `
      <div class="page-header">
        <div>
          <h1>Meus ingressos</h1>
          <p class="muted">Acompanhe o status e o código dos seus ingressos. Recarregue a página para atualizar pagamentos pendentes.</p>
        </div>
        <a href="/" class="btn btn-secondary">Voltar para a vitrine</a>
      </div>
      ${content}
    `
  });
}
