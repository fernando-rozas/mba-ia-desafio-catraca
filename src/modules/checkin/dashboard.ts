import { pool } from '../../db/pool.js';
import { NotFoundError } from '../../shared/errors.js';
import { formatBrl } from '../../shared/format.js';
import type { EventStatus } from '../../shared/types.js';

export interface EventDashboardMetrics {
  eventId: string;
  capacity: number;
  status: EventStatus;
  confirmed: number;
  pending: number;
  checkins: number;
  refunded: number;
  availableSeats: number;
  revenueCents: number;
  revenueFormatted: string;
}

interface DashboardQueryRow {
  id: string;
  capacity: number;
  status: EventStatus;
  confirmed: number;
  pending: number;
  checkins: number;
  refunded: number;
  revenue_cents: string;
}

export async function getEventDashboard(
  eventId: string
): Promise<EventDashboardMetrics> {
  const result = await pool.query<DashboardQueryRow>(
    `SELECT
       e.id,
       e.capacity,
       e.status,
       COUNT(t.id) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
       COUNT(t.id) FILTER (WHERE t.status = 'pending')::int AS pending,
       COUNT(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in = TRUE)::int AS checkins,
       COUNT(t.id) FILTER (WHERE t.status = 'refunded')::int AS refunded,
       COALESCE(SUM(t.price_paid_cents) FILTER (WHERE t.status = 'confirmed'), 0)::bigint AS revenue_cents
     FROM events e
     LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.id = $1
     GROUP BY e.id, e.capacity, e.status`,
    [eventId]
  );

  const row = result.rows[0];
  if (!row) {
    throw new NotFoundError('Evento não encontrado');
  }

  const confirmed = Number(row.confirmed);
  const pending = Number(row.pending);
  const checkins = Number(row.checkins);
  const refunded = Number(row.refunded);
  const revenueCents = Number(row.revenue_cents);
  const availableSeats =
    row.status === 'cancelled'
      ? 0
      : Math.max(0, row.capacity - (confirmed + pending));

  return {
    eventId: row.id,
    capacity: row.capacity,
    status: row.status,
    confirmed,
    pending,
    checkins,
    refunded,
    availableSeats,
    revenueCents,
    revenueFormatted: formatBrl(revenueCents)
  };
}
