import { pool } from '../../db/pool.js';
import { NotFoundError } from '../../shared/errors.js';
import type { EventStatus, TicketStatus } from '../../shared/types.js';

export type CheckinReason =
  | 'invalid_ticket'
  | 'event_cancelled'
  | 'not_confirmed'
  | 'already_checked_in'
  | 'ok';

export interface CheckinResult {
  ok: boolean;
  reason: CheckinReason;
  message: string;
  ticketId?: string;
}

interface LockedEventRow {
  id: string;
  status: EventStatus;
  organizer_id: string;
}

interface LockedTicketRow {
  id: string;
  event_id: string;
  status: TicketStatus;
  checked_in: boolean;
}

export async function performCheckin(
  eventId: string,
  organizerId: string,
  rawCode: string
): Promise<CheckinResult> {
  const code = rawCode.trim().toUpperCase();
  const client = await pool.connect();
  let transactionOpen = false;

  try {
    await client.query('BEGIN');
    transactionOpen = true;

    const eventResult = await client.query<LockedEventRow>(
      `SELECT id, status, organizer_id
       FROM events
       WHERE id = $1 AND organizer_id = $2
       FOR UPDATE`,
      [eventId, organizerId]
    );

    const event = eventResult.rows[0];
    if (!event) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      throw new NotFoundError('Evento não encontrado');
    }

    const ticketResult =
      code.length > 0
        ? await client.query<LockedTicketRow>(
            `SELECT id, event_id, status, checked_in
             FROM tickets
             WHERE UPPER(code) = $1
             FOR UPDATE`,
            [code]
          )
        : { rows: [] as LockedTicketRow[] };

    const ticket = ticketResult.rows[0];

    // R10 Condition 1: Non-existent code or ticket belonging to another event
    if (!ticket || ticket.event_id !== event.id) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return {
        ok: false,
        reason: 'invalid_ticket',
        message: 'Ingresso inválido para este evento'
      };
    }

    // R10 Condition 2: Cancelled event
    if (event.status === 'cancelled') {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return {
        ok: false,
        reason: 'event_cancelled',
        message: 'Evento cancelado'
      };
    }

    // R10 Condition 3: Ticket is not confirmed (pending, declined, cancelled, refunded)
    if (ticket.status !== 'confirmed') {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return {
        ok: false,
        reason: 'not_confirmed',
        message: 'Ingresso não confirmado'
      };
    }

    // R10 Condition 4: Ticket already checked in
    if (ticket.checked_in) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return {
        ok: false,
        reason: 'already_checked_in',
        message: 'Ingresso já utilizado'
      };
    }

    // R10 Condition 5: Release entry and persist checked_in = TRUE
    await client.query(
      `UPDATE tickets
       SET checked_in = TRUE, checked_in_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [ticket.id]
    );

    await client.query('COMMIT');
    transactionOpen = false;

    return {
      ok: true,
      reason: 'ok',
      message: 'Entrada liberada',
      ticketId: ticket.id
    };
  } catch (err) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure when propagating original error
      }
    }
    throw err;
  } finally {
    client.release();
  }
}
