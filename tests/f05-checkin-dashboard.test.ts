import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';
import { createApp } from '../src/app.js';
import { getEventDashboard } from '../src/modules/checkin/dashboard.js';
import { registerCheckinExtensions } from '../src/modules/checkin/routes.js';
import { performCheckin } from '../src/modules/checkin/service.js';
import {
  createEvent,
  publishEvent,
  updateEvent
} from '../src/modules/events/service.js';
import { clearPendingGatewayTimers } from '../src/modules/purchases/gateway.js';
import {
  createPurchase,
  getTicketById
} from '../src/modules/purchases/service.js';
import { NotFoundError } from '../src/shared/errors.js';
import type { TicketStatus } from '../src/shared/types.js';
import {
  pool,
  resetAndSeedTestDb,
  setupTestDb,
  teardownTestDb
} from './helpers/db.js';

function futureDateInput(daysAhead = 15, hour = 20, minute = 0): string {
  const date = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${year}-${month}-${day}T${hh}:${mm}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForTicketStatus(
  ticketId: string,
  expectedStatus: TicketStatus,
  timeoutMs = 3000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ticket = await getTicketById(ticketId);
    if (ticket?.status === expectedStatus) {
      return;
    }
    await sleep(25);
  }
  const latest = await getTicketById(ticketId);
  throw new Error(
    `Timed out waiting for ticket ${ticketId} to reach status "${expectedStatus}" (last status: "${latest?.status ?? 'null'}")`
  );
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  email: string,
  password: string
) {
  const agent = request.agent(app);
  const res = await agent.post('/login').type('form').send({ email, password });
  expect(res.status).toBe(302);
  return agent;
}

async function createPublishedEvent(overrides?: {
  name?: string;
  capacity?: number;
  priceCents?: number;
  organizerId?: string;
}) {
  const organizerId = overrides?.organizerId ?? 'usr_org_a';
  const created = await createEvent(organizerId, {
    name: overrides?.name ?? 'Noite de Jazz Catraca',
    startsAt: futureDateInput(20),
    location: 'Bar da Esquina',
    capacity: overrides?.capacity ?? 10,
    priceCents: overrides?.priceCents ?? 10000
  });
  return publishEvent(created.id, organizerId);
}

function extractTestIdContent(html: string, testId: string): string | null {
  const escaped = testId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`data-testid="${escaped}"[^>]*>([^<]*)<`, 'i');
  const match = regex.exec(html);
  return match ? (match[1]?.trim() ?? null) : null;
}

describe('F05 — Check-in e Painel do Evento', () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    clearPendingGatewayTimers();
    registerCheckinExtensions();
    await resetAndSeedTestDb();
  });

  afterEach(() => {
    clearPendingGatewayTimers();
  });

  afterAll(async () => {
    clearPendingGatewayTimers();
    await teardownTestDb();
  });

  describe('C-F05-01 & C-F05-03: Precedência estrita de R10, mensagens literais e persistência de checked_in (R10, XF-09)', () => {
    it('avalia todas as 5 condições de R10 na ordem exata e persiste checked_in = true no banco', async () => {
      const eventA = await createPublishedEvent({
        name: 'Evento Principal A',
        capacity: 10,
        priceCents: 10000,
        organizerId: 'usr_org_a'
      });
      const eventB = await createPublishedEvent({
        name: 'Outro Evento A2',
        capacity: 10,
        priceCents: 10000,
        organizerId: 'usr_org_a'
      });

      // (a) Confirmed ticket on eventA
      const confirmedPurchase = await createPurchase({
        eventId: eventA.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4111111111110001',
        channel: 'web'
      });
      await waitForTicketStatus(confirmedPurchase.ticketId, 'confirmed');

      // (c1) Declined ticket on eventA
      const declinedPurchase = await createPurchase({
        eventId: eventA.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4111111111110002',
        channel: 'web'
      });
      await waitForTicketStatus(declinedPurchase.ticketId, 'declined');

      // (c2) Pending ticket on eventA (slow approval card 0003 stays pending immediately)
      const pendingPurchase = await createPurchase({
        eventId: eventA.id,
        buyerEmail: 'parceiro@example.com',
        cardNumber: '4111111111110003',
        channel: 'partner'
      });

      // (e) Confirmed ticket belonging to eventB
      const otherEventPurchase = await createPurchase({
        eventId: eventB.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4111111111110001',
        channel: 'web'
      });
      await waitForTicketStatus(otherEventPurchase.ticketId, 'confirmed');

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');

      // (d) Non-existent code ZZZZZZZZ -> Condition 1
      const nonexistentRes = await orgA
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: 'ZZZZZZZZ' });
      expect(nonexistentRes.status).toBe(200);
      expect(extractTestIdContent(nonexistentRes.text, 'checkin-message')).toBe(
        'Ingresso inválido para este evento'
      );

      // (d2) Empty / whitespace-only code -> Condition 1
      const emptyCodeRes = await orgA
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: '   ' });
      expect(emptyCodeRes.status).toBe(200);
      expect(extractTestIdContent(emptyCodeRes.text, 'checkin-message')).toBe(
        'Ingresso inválido para este evento'
      );

      // (e) Valid confirmed code from another event -> Condition 1
      const otherEventRes = await orgA
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: otherEventPurchase.code });
      expect(otherEventRes.status).toBe(200);
      expect(extractTestIdContent(otherEventRes.text, 'checkin-message')).toBe(
        'Ingresso inválido para este evento'
      );
      const otherTicketAfter = await getTicketById(otherEventPurchase.ticketId);
      expect(otherTicketAfter?.checkedIn).toBe(false);

      // (c) Pending ticket -> Condition 3
      const pendingRes = await orgA
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: pendingPurchase.code });
      expect(pendingRes.status).toBe(200);
      expect(extractTestIdContent(pendingRes.text, 'checkin-message')).toBe(
        'Ingresso não confirmado'
      );

      // (c2) Declined ticket -> Condition 3
      const declinedRes = await orgA
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: declinedPurchase.code });
      expect(declinedRes.status).toBe(200);
      expect(extractTestIdContent(declinedRes.text, 'checkin-message')).toBe(
        'Ingresso não confirmado'
      );

      // (a) Confirmed ticket (submitted lowercase with spaces to verify normalization) -> Condition 5
      const okRes = await orgA
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: `  ${confirmedPurchase.code.toLowerCase()}  ` });
      expect(okRes.status).toBe(200);
      expect(extractTestIdContent(okRes.text, 'checkin-message')).toBe(
        'Entrada liberada'
      );
      expect(extractTestIdContent(okRes.text, 'dashboard-checkins')).toBe('1');

      // C-F05-03: Verify checked_in = true and checked_in_at persisted in DB
      const dbTicket = await pool.query<{
        checked_in: boolean;
        checked_in_at: Date | null;
      }>('SELECT checked_in, checked_in_at FROM tickets WHERE id = $1', [
        confirmedPurchase.ticketId
      ]);
      expect(dbTicket.rows[0]?.checked_in).toBe(true);
      expect(dbTicket.rows[0]?.checked_in_at).toBeInstanceOf(Date);

      const lookupTicket = await getTicketById(confirmedPurchase.ticketId);
      expect(lookupTicket?.checkedIn).toBe(true);

      // (b) Same confirmed code submitted a second time -> Condition 4
      const duplicateRes = await orgA
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: confirmedPurchase.code });
      expect(duplicateRes.status).toBe(200);
      expect(extractTestIdContent(duplicateRes.text, 'checkin-message')).toBe(
        'Ingresso já utilizado'
      );
    });

    it('respeita precedência em evento cancelado: Condição 1 (inválido/outro evento) vence Condição 2 (Evento cancelado), que vence Condições 3 e 4', async () => {
      const cancelledEvent = await createPublishedEvent({
        name: 'Evento Cancelado Teste',
        capacity: 5,
        priceCents: 10000,
        organizerId: 'usr_org_a'
      });
      const activeEvent = await createPublishedEvent({
        name: 'Evento Ativo Outro',
        capacity: 5,
        priceCents: 10000,
        organizerId: 'usr_org_a'
      });

      const refundedTicket = await createPurchase({
        eventId: cancelledEvent.id,
        buyerEmail: 'a@example.com',
        cardNumber: '4111111111110001',
        channel: 'partner'
      });
      await waitForTicketStatus(refundedTicket.ticketId, 'confirmed');

      const alreadyUsedTicket = await createPurchase({
        eventId: cancelledEvent.id,
        buyerEmail: 'b@example.com',
        cardNumber: '4111111111110001',
        channel: 'partner'
      });
      await waitForTicketStatus(alreadyUsedTicket.ticketId, 'confirmed');
      const firstCheckin = await performCheckin(
        cancelledEvent.id,
        'usr_org_a',
        alreadyUsedTicket.code
      );
      expect(firstCheckin.ok).toBe(true);

      const otherEventTicket = await createPurchase({
        eventId: activeEvent.id,
        buyerEmail: 'c@example.com',
        cardNumber: '4111111111110001',
        channel: 'partner'
      });
      await waitForTicketStatus(otherEventTicket.ticketId, 'confirmed');

      // Simulate cancelled event with refunded tickets (as F06 will transition them)
      await pool.query(
        "UPDATE events SET status = 'cancelled', updated_at = NOW() WHERE id = $1",
        [cancelledEvent.id]
      );
      await pool.query(
        "UPDATE tickets SET status = 'refunded', updated_at = NOW() WHERE event_id = $1 AND status = 'confirmed'",
        [cancelledEvent.id]
      );

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');

      // Condition 1 beats Condition 2: non-existent code on cancelled event -> Ingresso inválido para este evento
      const invalidOnCancelled = await orgA
        .post(`/organizer/events/${cancelledEvent.id}/checkin`)
        .type('form')
        .send({ code: 'ZZZZZZZZ' });
      expect(invalidOnCancelled.status).toBe(200);
      expect(
        extractTestIdContent(invalidOnCancelled.text, 'checkin-message')
      ).toBe('Ingresso inválido para este evento');

      // Condition 1 beats Condition 2: code from another event on cancelled event -> Ingresso inválido para este evento
      const otherOnCancelled = await orgA
        .post(`/organizer/events/${cancelledEvent.id}/checkin`)
        .type('form')
        .send({ code: otherEventTicket.code });
      expect(otherOnCancelled.status).toBe(200);
      expect(
        extractTestIdContent(otherOnCancelled.text, 'checkin-message')
      ).toBe('Ingresso inválido para este evento');

      // Condition 2 beats Condition 3: refunded ticket of the cancelled event -> Evento cancelado
      const refundedOnCancelled = await orgA
        .post(`/organizer/events/${cancelledEvent.id}/checkin`)
        .type('form')
        .send({ code: refundedTicket.code });
      expect(refundedOnCancelled.status).toBe(200);
      expect(
        extractTestIdContent(refundedOnCancelled.text, 'checkin-message')
      ).toBe('Evento cancelado');

      // Condition 2 beats Condition 3 & 4: previously checked-in ticket of cancelled event -> Evento cancelado
      const usedOnCancelled = await orgA
        .post(`/organizer/events/${cancelledEvent.id}/checkin`)
        .type('form')
        .send({ code: alreadyUsedTicket.code });
      expect(usedOnCancelled.status).toBe(200);
      expect(
        extractTestIdContent(usedOnCancelled.text, 'checkin-message')
      ).toBe('Evento cancelado');
    });

    it('garante atomicidade sob concorrência: dois check-ins simultâneos no mesmo ingresso liberam apenas uma entrada', async () => {
      const event = await createPublishedEvent({
        capacity: 5,
        priceCents: 10000
      });
      const purchase = await createPurchase({
        eventId: event.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4111111111110001',
        channel: 'web'
      });
      await waitForTicketStatus(purchase.ticketId, 'confirmed');

      const [res1, res2] = await Promise.all([
        performCheckin(event.id, 'usr_org_a', purchase.code),
        performCheckin(event.id, 'usr_org_a', purchase.code)
      ]);

      const messages = [res1.message, res2.message].sort();
      expect(messages).toEqual(['Entrada liberada', 'Ingresso já utilizado']);
      expect([res1.ok, res2.ok].filter(Boolean)).toHaveLength(1);
    });

    it('lança NotFoundError ao tentar performCheckin com organizerId diferente do dono', async () => {
      const event = await createPublishedEvent({ organizerId: 'usr_org_a' });
      await expect(
        performCheckin(event.id, 'usr_org_b', 'ZZZZZZZZ')
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('C-F05-02: Painel do evento com receita histórica, canais mistos e contadores exatos (R03, R05, R12, XF-08, XF-09)', () => {
    it('consolida 2 confirmados a R$ 100,00 (web + partner), mudança para R$ 150,00 e lotação 3, +1 confirmado a R$ 150,00 e 1 check-in', async () => {
      const event = await createPublishedEvent({
        name: 'Festival Histórico',
        capacity: 5,
        priceCents: 10000,
        organizerId: 'usr_org_a'
      });

      // 1 confirmed via web at R$ 100,00
      const webPurchase = await createPurchase({
        eventId: event.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4111111111110001',
        channel: 'web'
      });
      await waitForTicketStatus(webPurchase.ticketId, 'confirmed');

      // 1 confirmed via partner at R$ 100,00
      const partnerPurchase1 = await createPurchase({
        eventId: event.id,
        buyerEmail: 'parceiro1@example.com',
        cardNumber: '4111111111110001',
        channel: 'partner'
      });
      await waitForTicketStatus(partnerPurchase1.ticketId, 'confirmed');

      // Update event price to R$ 150,00 and capacity to 3 via F02 service (R03, XF-08)
      await updateEvent(event.id, 'usr_org_a', {
        name: 'Festival Histórico',
        startsAt: futureDateInput(20),
        location: 'Bar da Esquina',
        capacity: 3,
        priceCents: 15000
      });

      // +1 confirmed via partner at new price R$ 150,00
      const partnerPurchase2 = await createPurchase({
        eventId: event.id,
        buyerEmail: 'parceiro2@example.com',
        cardNumber: '4111111111110001',
        channel: 'partner'
      });
      await waitForTicketStatus(partnerPurchase2.ticketId, 'confirmed');

      // 1 check-in performed on webPurchase
      const checkin = await performCheckin(
        event.id,
        'usr_org_a',
        webPurchase.code
      );
      expect(checkin.ok).toBe(true);
      expect(checkin.message).toBe('Entrada liberada');

      // Service-level verification
      const metrics = await getEventDashboard(event.id);
      expect(metrics).toEqual({
        eventId: event.id,
        capacity: 3,
        status: 'published',
        confirmed: 3,
        pending: 0,
        checkins: 1,
        refunded: 0,
        availableSeats: 0,
        revenueCents: 35000,
        revenueFormatted: 'R$ 350,00'
      });

      // UI verification on GET /organizer/events/:id
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const pageRes = await orgA.get(`/organizer/events/${event.id}`);
      expect(pageRes.status).toBe(200);
      expect(pageRes.text).toContain('Painel do evento');
      expect(pageRes.text).toContain('Confirmados');
      expect(pageRes.text).toContain('Pendentes');
      expect(pageRes.text).toContain('Check-ins');
      expect(pageRes.text).toContain('Vagas disponíveis');
      expect(pageRes.text).toContain('Receita');
      expect(pageRes.text).toContain('Estornados');

      expect(extractTestIdContent(pageRes.text, 'dashboard-confirmed')).toBe(
        '3'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-pending')).toBe('0');
      expect(extractTestIdContent(pageRes.text, 'dashboard-checkins')).toBe(
        '1'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-available')).toBe(
        '0'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-revenue')).toBe(
        'R$ 350,00'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-refunded')).toBe(
        '0'
      );
    });

    it('calcula corretamente pendentes, recusados, estornados e métricas de evento cancelado', async () => {
      const event = await createPublishedEvent({
        name: 'Evento Métricas Completas',
        capacity: 5,
        priceCents: 8000,
        organizerId: 'usr_org_a'
      });

      // 1 confirmed
      const confirmed = await createPurchase({
        eventId: event.id,
        buyerEmail: 'c1@example.com',
        cardNumber: '4111111111110001',
        channel: 'web'
      });
      await waitForTicketStatus(confirmed.ticketId, 'confirmed');

      // 1 declined (does not occupy seat, does not count in confirmed/pending/revenue/refunded)
      const declined = await createPurchase({
        eventId: event.id,
        buyerEmail: 'd1@example.com',
        cardNumber: '4111111111110002',
        channel: 'partner'
      });
      await waitForTicketStatus(declined.ticketId, 'declined');

      // 1 pending (slow card 0003: occupies seat, increments pending, does not count in revenue)
      await createPurchase({
        eventId: event.id,
        buyerEmail: 'p1@example.com',
        cardNumber: '4111111111110003',
        channel: 'partner'
      });

      const beforeCancel = await getEventDashboard(event.id);
      expect(beforeCancel.confirmed).toBe(1);
      expect(beforeCancel.pending).toBe(1);
      expect(beforeCancel.checkins).toBe(0);
      expect(beforeCancel.refunded).toBe(0);
      expect(beforeCancel.availableSeats).toBe(3); // 5 - (1 + 1)
      expect(beforeCancel.revenueCents).toBe(8000);
      expect(beforeCancel.revenueFormatted).toBe('R$ 80,00');

      // Simulate event cancellation transitions (confirmed -> refunded, pending -> cancelled)
      clearPendingGatewayTimers();
      await pool.query(
        "UPDATE events SET status = 'cancelled', updated_at = NOW() WHERE id = $1",
        [event.id]
      );
      await pool.query(
        "UPDATE tickets SET status = 'refunded', updated_at = NOW() WHERE event_id = $1 AND status = 'confirmed'",
        [event.id]
      );
      await pool.query(
        "UPDATE tickets SET status = 'cancelled', updated_at = NOW() WHERE event_id = $1 AND status = 'pending'",
        [event.id]
      );

      const afterCancel = await getEventDashboard(event.id);
      expect(afterCancel.confirmed).toBe(0);
      expect(afterCancel.pending).toBe(0);
      expect(afterCancel.checkins).toBe(0);
      expect(afterCancel.refunded).toBe(1);
      expect(afterCancel.availableSeats).toBe(0);
      expect(afterCancel.revenueCents).toBe(0);
      expect(afterCancel.revenueFormatted).toBe('R$ 0,00');

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const pageRes = await orgA.get(`/organizer/events/${event.id}`);
      expect(pageRes.status).toBe(200);
      expect(extractTestIdContent(pageRes.text, 'dashboard-confirmed')).toBe(
        '0'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-pending')).toBe('0');
      expect(extractTestIdContent(pageRes.text, 'dashboard-checkins')).toBe(
        '0'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-available')).toBe(
        '0'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-revenue')).toBe(
        'R$ 0,00'
      );
      expect(extractTestIdContent(pageRes.text, 'dashboard-refunded')).toBe(
        '1'
      );
    });
  });

  describe('C-F05-04: Proteção de acesso ao painel e check-in (R13, XF-07)', () => {
    it('bloqueia Organizador B, participante e visitante no painel e no check-in do evento do Organizador A sem vazar dados', async () => {
      const eventA = await createPublishedEvent({
        name: 'Evento Secreto Org A',
        capacity: 5,
        priceCents: 25000,
        organizerId: 'usr_org_a'
      });

      const purchase = await createPurchase({
        eventId: eventA.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4111111111110001',
        channel: 'web'
      });
      await waitForTicketStatus(purchase.ticketId, 'confirmed');

      const orgB = await loginAs(app, 'org-b@catraca.local', 'OrganizadorB123!');
      const participant = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );
      const visitor = request.agent(app);

      // Organizer B -> 403 on GET and POST
      const orgBGet = await orgB.get(`/organizer/events/${eventA.id}`);
      expect(orgBGet.status).toBe(403);
      expect(orgBGet.text).not.toContain('Evento Secreto Org A');
      expect(orgBGet.text).not.toContain('dashboard-confirmed');
      expect(orgBGet.text).not.toContain('R$ 250,00');

      const orgBPost = await orgB
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: purchase.code });
      expect(orgBPost.status).toBe(403);
      expect(orgBPost.text).not.toContain('Entrada liberada');
      expect(orgBPost.text).not.toContain('dashboard-confirmed');

      // Participant -> 403 on GET and POST
      const partGet = await participant.get(`/organizer/events/${eventA.id}`);
      expect(partGet.status).toBe(403);
      expect(partGet.text).not.toContain('Evento Secreto Org A');
      expect(partGet.text).not.toContain('dashboard-confirmed');

      const partPost = await participant
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: purchase.code });
      expect(partPost.status).toBe(403);
      expect(partPost.text).not.toContain('Entrada liberada');
      expect(partPost.text).not.toContain('dashboard-confirmed');

      // Visitor -> 302 redirect to /login on GET and POST
      const visitorGet = await visitor.get(`/organizer/events/${eventA.id}`);
      expect(visitorGet.status).toBe(302);
      expect(visitorGet.headers.location).toBe('/login');

      const visitorPost = await visitor
        .post(`/organizer/events/${eventA.id}/checkin`)
        .type('form')
        .send({ code: purchase.code });
      expect(visitorPost.status).toBe(302);
      expect(visitorPost.headers.location).toBe('/login');

      // Ticket MUST remain unchecked in DB
      const ticketAfter = await getTicketById(purchase.ticketId);
      expect(ticketAfter?.checkedIn).toBe(false);
    });
  });
});
