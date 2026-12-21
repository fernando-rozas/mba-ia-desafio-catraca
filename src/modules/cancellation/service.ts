import { withTransaction } from '../../db/pool.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import type { EventStatus } from '../../shared/types.js';

export class InvalidEventStateError extends ConflictError {
  constructor(message: string) {
    super(message, 'invalid_event_state');
  }
}

export interface CancelEventResult {
  eventId: string;
  refundedCount: number;
  cancelledCount: number;
}

interface LockedEventRow {
  id: string;
  status: EventStatus;
  organizer_id: string;
}

export async function cancelEvent(
  eventId: string,
  organizerId: string
): Promise<CancelEventResult> {
  return withTransaction<CancelEventResult>(async (client) => {
    const existingResult = await client.query<LockedEventRow>(
      `SELECT id, status, organizer_id
       FROM events
       WHERE id = $1 AND organizer_id = $2
       FOR UPDATE`,
      [eventId, organizerId]
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      throw new NotFoundError('Evento não encontrado ou acesso negado');
    }

    if (existing.status === 'draft') {
      throw new InvalidEventStateError(
        'Apenas eventos publicados podem ser cancelados.'
      );
    }

    if (existing.status === 'cancelled') {
      throw new InvalidEventStateError(
        'Este evento já foi cancelado de forma irreversível.'
      );
    }

    if (existing.status !== 'published') {
      throw new InvalidEventStateError(
        'Este evento não pode ser cancelado no estado atual.'
      );
    }

    await client.query(
      `UPDATE events
       SET status = 'cancelled', updated_at = NOW()
       WHERE id = $1`,
      [existing.id]
    );

    const refundedResult = await client.query(
      `UPDATE tickets
       SET status = 'refunded', updated_at = NOW()
       WHERE event_id = $1 AND status = 'confirmed'`,
      [existing.id]
    );

    const cancelledResult = await client.query(
      `UPDATE tickets
       SET status = 'cancelled', updated_at = NOW()
       WHERE event_id = $1 AND status = 'pending'`,
      [existing.id]
    );

    return {
      eventId: existing.id,
      refundedCount: refundedResult.rowCount ?? 0,
      cancelledCount: cancelledResult.rowCount ?? 0
    };
  });
}
