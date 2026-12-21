import crypto from 'node:crypto';
import { pool, withTransaction } from '../../db/pool.js';
import {
  ConflictError,
  EventCancelledError,
  NotFoundError,
  ValidationError
} from '../../shared/errors.js';
import type { EventRecord, EventStatus } from '../../shared/types.js';

const MAX_PG_INT = 2_147_483_647;
const SAO_PAULO_OFFSET = '-03:00';
const LOCAL_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const HAS_TIMEZONE_REGEX = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export interface EventWithAvailability extends EventRecord {
  occupiedSeats: number;
  availableSeats: number;
}

export interface EventInput {
  name: string;
  startsAt: Date | string;
  location: string;
  capacity: number;
  priceCents: number;
}

interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  location: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  created_at: Date;
  updated_at: Date;
}

interface EventWithOccupiedRow extends EventRow {
  occupied_seats: number;
}

interface ValidatedEventInput {
  name: string;
  startsAt: Date;
  location: string;
  capacity: number;
  priceCents: number;
}

export function computeAvailableSeats(
  status: EventStatus,
  capacity: number,
  occupiedSeats: number
): number {
  if (status === 'cancelled') {
    return 0;
  }
  return Math.max(0, capacity - occupiedSeats);
}

function mapEventRow(
  row: EventRow,
  occupiedSeats: number
): EventWithAvailability {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    startsAt: row.starts_at,
    location: row.location,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    occupiedSeats,
    availableSeats: computeAvailableSeats(row.status, row.capacity, occupiedSeats)
  };
}

export function parseCapacityInput(
  raw: string | number | undefined | null
): number | null {
  if (raw === undefined || raw === null) {
    return null;
  }

  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? raw : null;
  }

  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function parseEventDateInput(
  raw: Date | string | undefined | null
): Date | null {
  if (raw === undefined || raw === null) {
    return null;
  }

  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const localMatch = LOCAL_DATETIME_REGEX.exec(trimmed);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4]);
    const minute = Number(localMatch[5]);
    const second = localMatch[6] ? Number(localMatch[6]) : 0;

    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59 ||
      second < 0 ||
      second > 59
    ) {
      return null;
    }

    const iso = `${localMatch[1]}-${localMatch[2]}-${localMatch[3]}T${localMatch[4]}:${localMatch[5]}:${localMatch[6] ?? '00'}${localMatch[7] ? `.${localMatch[7]}` : ''}${SAO_PAULO_OFFSET}`;
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }

    // Verify calendar date did not overflow (e.g. Feb 30 -> Mar 2)
    const saoPauloWallClock = new Date(parsed.getTime() - 3 * 60 * 60 * 1000);
    if (
      saoPauloWallClock.getUTCFullYear() !== year ||
      saoPauloWallClock.getUTCMonth() + 1 !== month ||
      saoPauloWallClock.getUTCDate() !== day
    ) {
      return null;
    }

    return parsed;
  }

  if (HAS_TIMEZONE_REGEX.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

function validateEventInput(input: EventInput): ValidatedEventInput {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length === 0) {
    throw new ValidationError('Informe o nome do evento.');
  }

  const startsAt = parseEventDateInput(input.startsAt);
  if (!startsAt) {
    throw new ValidationError('Informe uma data e hora de início válida.');
  }

  if (startsAt.getTime() <= Date.now()) {
    throw new ValidationError('A data e hora de início deve estar no futuro.');
  }

  const location =
    typeof input.location === 'string' ? input.location.trim() : '';
  if (location.length === 0) {
    throw new ValidationError('Informe o local do evento.');
  }

  if (
    typeof input.capacity !== 'number' ||
    !Number.isInteger(input.capacity) ||
    input.capacity < 1 ||
    input.capacity > MAX_PG_INT
  ) {
    throw new ValidationError(
      'A lotação deve ser um número inteiro maior ou igual a 1.'
    );
  }

  if (
    typeof input.priceCents !== 'number' ||
    !Number.isInteger(input.priceCents) ||
    input.priceCents <= 0 ||
    input.priceCents > MAX_PG_INT
  ) {
    throw new ValidationError('O preço deve ser um valor maior que R$ 0,00.');
  }

  return {
    name,
    startsAt,
    location,
    capacity: input.capacity,
    priceCents: input.priceCents
  };
}

export async function createEvent(
  organizerId: string,
  input: EventInput
): Promise<EventWithAvailability> {
  const validated = validateEventInput(input);
  const id = `evt_${crypto.randomBytes(4).toString('hex')}`;

  const result = await pool.query<EventRow>(
    `INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status, created_at, updated_at`,
    [
      id,
      organizerId,
      validated.name,
      validated.startsAt,
      validated.location,
      validated.capacity,
      validated.priceCents
    ]
  );

  const created = result.rows[0];
  if (!created) {
    throw new Error('Falha ao criar evento.');
  }

  return mapEventRow(created, 0);
}

export async function listOrganizerEvents(
  organizerId: string
): Promise<EventWithAvailability[]> {
  const result = await pool.query<EventWithOccupiedRow>(
    `SELECT
       e.id,
       e.organizer_id,
       e.name,
       e.starts_at,
       e.location,
       e.capacity,
       e.price_cents,
       e.status,
       e.created_at,
       e.updated_at,
       COALESCE(
         COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')),
         0
       )::int AS occupied_seats
     FROM events e
     LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.organizer_id = $1
     GROUP BY e.id
     ORDER BY e.created_at DESC, e.starts_at ASC`,
    [organizerId]
  );

  return result.rows.map((row) => mapEventRow(row, row.occupied_seats));
}

export async function listPublicEvents(): Promise<EventWithAvailability[]> {
  const result = await pool.query<EventWithOccupiedRow>(
    `SELECT
       e.id,
       e.organizer_id,
       e.name,
       e.starts_at,
       e.location,
       e.capacity,
       e.price_cents,
       e.status,
       e.created_at,
       e.updated_at,
       COALESCE(
         COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')),
         0
       )::int AS occupied_seats
     FROM events e
     LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.status = 'published'
     GROUP BY e.id
     ORDER BY e.starts_at ASC, e.created_at ASC`
  );

  return result.rows.map((row) => mapEventRow(row, row.occupied_seats));
}

export async function getEventById(
  eventId: string
): Promise<EventWithAvailability | null> {
  const result = await pool.query<EventWithOccupiedRow>(
    `SELECT
       e.id,
       e.organizer_id,
       e.name,
       e.starts_at,
       e.location,
       e.capacity,
       e.price_cents,
       e.status,
       e.created_at,
       e.updated_at,
       COALESCE(
         COUNT(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')),
         0
       )::int AS occupied_seats
     FROM events e
     LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.id = $1
     GROUP BY e.id`,
    [eventId]
  );

  const row = result.rows[0];
  return row ? mapEventRow(row, row.occupied_seats) : null;
}

export async function updateEvent(
  eventId: string,
  organizerId: string,
  input: EventInput
): Promise<EventWithAvailability> {
  return withTransaction(async (client) => {
    const existingResult = await client.query<EventRow>(
      `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status, created_at, updated_at
       FROM events
       WHERE id = $1 AND organizer_id = $2
       FOR UPDATE`,
      [eventId, organizerId]
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      throw new NotFoundError('Evento não encontrado ou acesso negado');
    }

    if (existing.status === 'cancelled') {
      throw new EventCancelledError(
        'Este evento foi cancelado e não pode ser editado.'
      );
    }

    const validated = validateEventInput(input);

    const occupiedResult = await client.query<{ occupied_seats: number }>(
      `SELECT COUNT(*)::int AS occupied_seats
       FROM tickets
       WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [eventId]
    );
    const occupiedSeats = occupiedResult.rows[0]?.occupied_seats ?? 0;

    if (validated.capacity < occupiedSeats) {
      throw new ValidationError(
        `A lotação não pode ser menor que as vagas ocupadas (${occupiedSeats}).`
      );
    }

    const updatedResult = await client.query<EventRow>(
      `UPDATE events
       SET name = $1,
           starts_at = $2,
           location = $3,
           capacity = $4,
           price_cents = $5,
           updated_at = NOW()
       WHERE id = $6 AND organizer_id = $7
       RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status, created_at, updated_at`,
      [
        validated.name,
        validated.startsAt,
        validated.location,
        validated.capacity,
        validated.priceCents,
        eventId,
        organizerId
      ]
    );

    const updated = updatedResult.rows[0];
    if (!updated) {
      throw new Error('Falha ao atualizar evento.');
    }

    return mapEventRow(updated, occupiedSeats);
  });
}

export async function publishEvent(
  eventId: string,
  organizerId: string
): Promise<EventWithAvailability> {
  return withTransaction(async (client) => {
    const existingResult = await client.query<EventRow>(
      `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status, created_at, updated_at
       FROM events
       WHERE id = $1 AND organizer_id = $2
       FOR UPDATE`,
      [eventId, organizerId]
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      throw new NotFoundError('Evento não encontrado ou acesso negado');
    }

    if (existing.status === 'cancelled') {
      throw new EventCancelledError(
        'Este evento foi cancelado e não pode ser publicado.'
      );
    }

    if (existing.status !== 'draft') {
      throw new ConflictError(
        'Este evento já está publicado.',
        'invalid_event_state'
      );
    }

    const updatedResult = await client.query<EventRow>(
      `UPDATE events
       SET status = 'published',
           updated_at = NOW()
       WHERE id = $1 AND organizer_id = $2
       RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status, created_at, updated_at`,
      [eventId, organizerId]
    );

    const updated = updatedResult.rows[0];
    if (!updated) {
      throw new Error('Falha ao publicar evento.');
    }

    const occupiedResult = await client.query<{ occupied_seats: number }>(
      `SELECT COUNT(*)::int AS occupied_seats
       FROM tickets
       WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [eventId]
    );
    const occupiedSeats = occupiedResult.rows[0]?.occupied_seats ?? 0;

    return mapEventRow(updated, occupiedSeats);
  });
}
