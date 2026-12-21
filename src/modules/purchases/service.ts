import crypto from 'node:crypto';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import type {
  EventStatus,
  TicketChannel,
  TicketStatus
} from '../../shared/types.js';
import { isValidCardNumber, scheduleGatewayPayment } from './gateway.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const MAX_INSERT_ATTEMPTS = 5;

export class InvalidCardError extends AppError {
  constructor(
    message = 'Número do cartão inválido. Informe exatamente 16 dígitos numéricos.'
  ) {
    super(message, 422, 'invalid_request', true);
  }
}

export class EventNotAvailableError extends AppError {
  constructor(message = 'Evento não encontrado ou indisponível para compra.') {
    super(message, 404, 'event_not_available', true);
  }
}

export class SoldOutError extends AppError {
  constructor(message = 'Ingressos esgotados para este evento.') {
    super(message, 409, 'sold_out', true);
  }
}

export interface CreatePurchaseInput {
  eventId: string;
  buyerEmail: string;
  cardNumber: string;
  userId?: string | null;
  channel: TicketChannel;
}

export interface CreatePurchaseResult {
  ticketId: string;
  code: string;
  eventId: string;
  status: 'pending';
  pricePaidCents: number;
}

export interface UserTicketSummary {
  ticketId: string;
  code: string;
  eventId: string;
  eventName: string;
  eventStartsAt: Date;
  eventLocation: string;
  status: TicketStatus;
  checkedIn: boolean;
  pricePaidCents: number;
  createdAt: Date;
}

export interface TicketLookupRecord {
  ticketId: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
  pricePaidCents: number;
  channel: TicketChannel;
  buyerEmail: string;
  userId: string | null;
}

interface LockedEventRow {
  id: string;
  capacity: number;
  status: EventStatus;
  price_cents: number;
}

interface UserTicketRow {
  id: string;
  code: string;
  event_id: string;
  event_name: string;
  event_starts_at: Date;
  event_location: string;
  status: TicketStatus;
  checked_in: boolean;
  price_paid_cents: number;
  created_at: Date;
}

interface TicketLookupRow {
  id: string;
  code: string;
  event_id: string;
  status: TicketStatus;
  checked_in: boolean;
  price_paid_cents: number;
  channel: TicketChannel;
  buyer_email: string;
  user_id: string | null;
}

function generateTicketId(): string {
  return `tkt_${crypto.randomBytes(5).toString('hex')}`;
}

function generateTicketCode(): string {
  const bytes = crypto.randomBytes(CODE_LENGTH);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    const byte = bytes[i] ?? 0;
    code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

export async function createPurchase(
  input: CreatePurchaseInput
): Promise<CreatePurchaseResult> {
  if (!isValidCardNumber(input.cardNumber)) {
    throw new InvalidCardError();
  }

  const normalizedEmail = input.buyerEmail.trim().toLowerCase();

  const created = await withTransaction<CreatePurchaseResult>(async (client) => {
    const eventResult = await client.query<LockedEventRow>(
      `SELECT id, capacity, status, price_cents
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [input.eventId]
    );

    const event = eventResult.rows[0];
    if (!event || event.status !== 'published') {
      throw new EventNotAvailableError();
    }

    const occupiedResult = await client.query<{ occupied: number }>(
      `SELECT COUNT(*)::int AS occupied
       FROM tickets
       WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [event.id]
    );

    const occupied = occupiedResult.rows[0]?.occupied ?? 0;
    if (occupied >= event.capacity) {
      throw new SoldOutError();
    }

    let ticketId = '';
    let code = '';

    for (let attempt = 1; attempt <= MAX_INSERT_ATTEMPTS; attempt += 1) {
      ticketId = generateTicketId();
      code = generateTicketCode();

      await client.query('SAVEPOINT insert_ticket');
      try {
        await client.query(
          `INSERT INTO tickets (
             id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in, channel
           )
           VALUES ($1, $2, $3, $4, $5, 'pending', $6, FALSE, $7)`,
          [
            ticketId,
            event.id,
            input.userId ?? null,
            normalizedEmail,
            code,
            event.price_cents,
            input.channel
          ]
        );
        await client.query('RELEASE SAVEPOINT insert_ticket');
        break;
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT insert_ticket');
        if (isPgUniqueViolation(err) && attempt < MAX_INSERT_ATTEMPTS) {
          continue;
        }
        throw err;
      }
    }

    return {
      ticketId,
      code,
      eventId: event.id,
      status: 'pending',
      pricePaidCents: event.price_cents
    };
  });

  // Schedule async gateway processing strictly AFTER COMMIT without blocking response (R06)
  scheduleGatewayPayment(created.ticketId, input.cardNumber);

  return created;
}

export async function listUserTickets(
  userId: string
): Promise<UserTicketSummary[]> {
  const result = await pool.query<UserTicketRow>(
    `SELECT
       t.id,
       t.code,
       t.event_id,
       e.name AS event_name,
       e.starts_at AS event_starts_at,
       e.location AS event_location,
       t.status,
       t.checked_in,
       t.price_paid_cents,
       t.created_at
     FROM tickets t
     INNER JOIN events e ON e.id = t.event_id
     WHERE t.user_id = $1
     ORDER BY t.created_at DESC, t.id DESC`,
    [userId]
  );

  return result.rows.map((row) => ({
    ticketId: row.id,
    code: row.code,
    eventId: row.event_id,
    eventName: row.event_name,
    eventStartsAt: row.event_starts_at,
    eventLocation: row.event_location,
    status: row.status,
    checkedIn: row.checked_in,
    pricePaidCents: row.price_paid_cents,
    createdAt: row.created_at
  }));
}

export async function getTicketById(
  ticketId: string
): Promise<TicketLookupRecord | null> {
  const result = await pool.query<TicketLookupRow>(
    `SELECT
       id,
       code,
       event_id,
       status,
       checked_in,
       price_paid_cents,
       channel,
       buyer_email,
       user_id
     FROM tickets
     WHERE id = $1`,
    [ticketId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    ticketId: row.id,
    code: row.code,
    eventId: row.event_id,
    status: row.status,
    checkedIn: row.checked_in,
    pricePaidCents: row.price_paid_cents,
    channel: row.channel,
    buyerEmail: row.buyer_email,
    userId: row.user_id
  };
}
