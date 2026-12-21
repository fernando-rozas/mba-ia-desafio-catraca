export type UserRole = 'participant' | 'organizer';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export type TicketStatus =
  | 'pending'
  | 'confirmed'
  | 'declined'
  | 'cancelled'
  | 'refunded';

export type TicketChannel = 'web' | 'partner';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface UserRecord extends SessionUser {
  passwordHash: string;
  createdAt: Date;
}

export interface EventRecord {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  location: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface TicketRecord {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  code: string;
  status: TicketStatus;
  pricePaidCents: number;
  checkedIn: boolean;
  checkedInAt: Date | null;
  channel: TicketChannel;
  createdAt: Date;
  updatedAt: Date;
}

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado'
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Rascunho',
  published: 'Publicado',
  cancelled: 'Cancelado'
};

declare module 'express-serve-static-core' {
  interface Request {
    currentUser?: SessionUser | null;
  }
}
