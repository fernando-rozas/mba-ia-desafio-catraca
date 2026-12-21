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
import { config } from '../src/config.js';
import { registerCancellationExtension } from '../src/modules/cancellation/routes.js';
import {
  cancelEvent,
  InvalidEventStateError
} from '../src/modules/cancellation/service.js';
import { getEventDashboard } from '../src/modules/checkin/dashboard.js';
import { registerCheckinExtensions } from '../src/modules/checkin/routes.js';
import { performCheckin } from '../src/modules/checkin/service.js';
import { registerStorefrontPurchaseSlot } from '../src/modules/events/extensions.js';
import {
  createEvent,
  getEventById,
  publishEvent
} from '../src/modules/events/service.js';
import { clearPendingGatewayTimers } from '../src/modules/purchases/gateway.js';
import {
  createPurchase,
  EventNotAvailableError,
  getTicketById
} from '../src/modules/purchases/service.js';
import { renderStorefrontPurchaseSlot } from '../src/modules/purchases/views.js';
import { NotFoundError } from '../src/shared/errors.js';
import type { TicketStatus } from '../src/shared/types.js';
import {
  pool,
  resetAndSeedTestDb,
  setupTestDb,
  teardownTestDb
} from './helpers/db.js';

const PARTNER_API_KEY = config.partnerApiKey;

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
    name: overrides?.name ?? 'Show Cancelamento E3',
    startsAt: futureDateInput(20),
    location: 'Bar Catraca',
    capacity: overrides?.capacity ?? 10,
    priceCents: overrides?.priceCents ?? 12000
  });
  return publishEvent(created.id, organizerId);
}

function extractTestIdContent(html: string, testId: string): string | null {
  const escaped = testId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`data-testid="${escaped}"[^>]*>([^<]*)<`, 'i');
  const match = regex.exec(html);
  return match ? (match[1]?.trim() ?? null) : null;
}

describe('F06 — Cancelamento Irreversível de Evento e Estorno', () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    clearPendingGatewayTimers();
    registerStorefrontPurchaseSlot(renderStorefrontPurchaseSlot);
    registerCheckinExtensions();
    registerCancellationExtension();
    await resetAndSeedTestDb();
  });

  afterEach(() => {
    clearPendingGatewayTimers();
  });

  afterAll(async () => {
    clearPendingGatewayTimers();
    await teardownTestDb();
  });

  describe('C-F06-01: Cancelamento irreversível, vitrine, bloqueio de edição/republicação e controle de acesso (R02, R11, R13, XF-10)', () => {
    it('cancela evento publicado, remove da vitrine, oculta/bloqueia edição e publicação, rejeita rascunho e recancelamento', async () => {
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const participant = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );

      // 1. Draft event cannot be cancelled and does not show cancel button
      const draft = await createEvent('usr_org_a', {
        name: 'Evento Rascunho E3',
        startsAt: futureDateInput(20),
        location: 'Clube Central',
        capacity: 20,
        priceCents: 10000
      });

      const draftMgmtRes = await orgA.get(`/organizer/events/${draft.id}`);
      expect(draftMgmtRes.status).toBe(200);
      expect(draftMgmtRes.text).not.toContain(`/${draft.id}/cancel`);
      expect(draftMgmtRes.text).not.toContain('data-testid="cancel-event-button"');

      const cancelDraftRes = await orgA.post(`/organizer/events/${draft.id}/cancel`);
      expect(cancelDraftRes.status).toBe(409);
      expect(cancelDraftRes.text).toContain(
        'Apenas eventos publicados podem ser cancelados.'
      );
      expect((await getEventById(draft.id))?.status).toBe('draft');

      // 2. Publish event -> appears on storefront and management page shows cancel button
      const published = await publishEvent(draft.id, 'usr_org_a');
      expect(published.status).toBe('published');

      const storefrontBefore = await request(app).get('/');
      expect(storefrontBefore.status).toBe(200);
      expect(storefrontBefore.text).toContain('Evento Rascunho E3');

      const pubMgmtRes = await orgA.get(`/organizer/events/${published.id}`);
      expect(pubMgmtRes.status).toBe(200);
      expect(pubMgmtRes.text).toContain(
        `action="/organizer/events/${published.id}/cancel"`
      );
      expect(pubMgmtRes.text).toContain('Cancelar evento');

      // 3. Cancel published event -> 302 redirect to /organizer/events/:id?cancelled=1
      const cancelRes = await orgA.post(`/organizer/events/${published.id}/cancel`);
      expect(cancelRes.status).toBe(302);
      expect(cancelRes.headers.location).toBe(
        `/organizer/events/${published.id}?cancelled=1`
      );

      const dbAfterCancel = await getEventById(published.id);
      expect(dbAfterCancel?.status).toBe('cancelled');
      expect(dbAfterCancel?.availableSeats).toBe(0);

      // 4. Management page after cancellation shows banner + irreversible notice, hides edit/publish/cancel forms
      const mgmtAfterRes = await orgA.get(
        `/organizer/events/${published.id}?cancelled=1`
      );
      expect(mgmtAfterRes.status).toBe(200);
      expect(mgmtAfterRes.text).toContain('Evento cancelado de forma irreversível.');
      expect(mgmtAfterRes.text).toContain('Evento cancelado');
      expect(mgmtAfterRes.text).toContain(
        'Este evento foi cancelado irreversivelmente. Não é possível editar, republicar ou vender ingressos.'
      );
      expect(mgmtAfterRes.text).not.toContain(
        `action="/organizer/events/${published.id}/edit"`
      );
      expect(mgmtAfterRes.text).not.toContain(
        `action="/organizer/events/${published.id}/publish"`
      );
      expect(mgmtAfterRes.text).not.toContain(
        `action="/organizer/events/${published.id}/cancel"`
      );

      // 5. Storefront omits cancelled event and web purchase POST is rejected with 404
      const storefrontAfter = await request(app).get('/');
      expect(storefrontAfter.status).toBe(200);
      expect(storefrontAfter.text).not.toContain('Evento Rascunho E3');
      expect(storefrontAfter.text).not.toContain(published.id);

      const webPurchaseRes = await participant
        .post(`/events/${published.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(webPurchaseRes.status).toBe(404);

      const ticketCountRes = await pool.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1',
        [published.id]
      );
      expect(ticketCountRes.rows[0]?.count).toBe(0);

      // 6. POST /edit rejected with 409 and DB unchanged
      const editAfterCancel = await orgA
        .post(`/organizer/events/${published.id}/edit`)
        .type('form')
        .send({
          name: 'Nome Alterado Inválido',
          startsAt: futureDateInput(25),
          location: 'Outro Local',
          capacity: '30',
          price: '150,00'
        });
      expect(editAfterCancel.status).toBe(409);
      const stillOriginal = await getEventById(published.id);
      expect(stillOriginal?.name).toBe('Evento Rascunho E3');
      expect(stillOriginal?.status).toBe('cancelled');

      // 7. POST /publish rejected with 409 (irreversible)
      const publishAfterCancel = await orgA.post(
        `/organizer/events/${published.id}/publish`
      );
      expect(publishAfterCancel.status).toBe(409);
      expect((await getEventById(published.id))?.status).toBe('cancelled');

      // 8. Second POST /cancel rejected with 409 (irreversible)
      const secondCancel = await orgA.post(
        `/organizer/events/${published.id}/cancel`
      );
      expect(secondCancel.status).toBe(409);
      expect(secondCancel.text).toContain(
        'Este evento já foi cancelado de forma irreversível.'
      );
      expect((await getEventById(published.id))?.status).toBe('cancelled');
    });

    it('bloqueia Organizador B, participante e visitante ao tentar cancelar evento do Organizador A (R13)', async () => {
      const eventA = await createPublishedEvent({
        name: 'Evento Protegido Org A',
        organizerId: 'usr_org_a'
      });

      const orgB = await loginAs(app, 'org-b@catraca.local', 'OrganizadorB123!');
      const participant = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );
      const visitor = request.agent(app);

      // Organizer B -> 403
      const orgBRes = await orgB.post(`/organizer/events/${eventA.id}/cancel`);
      expect(orgBRes.status).toBe(403);
      expect(orgBRes.text).not.toContain('Evento Protegido Org A');

      // Participant -> 403
      const partRes = await participant.post(
        `/organizer/events/${eventA.id}/cancel`
      );
      expect(partRes.status).toBe(403);
      expect(partRes.text).not.toContain('Evento Protegido Org A');

      // Visitor -> 302 redirect to /login
      const visitorRes = await visitor.post(
        `/organizer/events/${eventA.id}/cancel`
      );
      expect(visitorRes.status).toBe(302);
      expect(visitorRes.headers.location).toBe('/login');

      // Service-level ownership check
      await expect(cancelEvent(eventA.id, 'usr_org_b')).rejects.toBeInstanceOf(
        NotFoundError
      );

      // Event MUST remain published
      expect((await getEventById(eventA.id))?.status).toBe('published');
    });

    it('lança InvalidEventStateError no serviço ao tentar cancelar rascunho ou evento já cancelado', async () => {
      const draft = await createEvent('usr_org_a', {
        name: 'Rascunho Serviço',
        startsAt: futureDateInput(12),
        location: 'Sala 1',
        capacity: 10,
        priceCents: 5000
      });

      await expect(cancelEvent(draft.id, 'usr_org_a')).rejects.toBeInstanceOf(
        InvalidEventStateError
      );

      await publishEvent(draft.id, 'usr_org_a');
      const firstResult = await cancelEvent(draft.id, 'usr_org_a');
      expect(firstResult).toEqual({
        eventId: draft.id,
        refundedCount: 0,
        cancelledCount: 0
      });

      await expect(cancelEvent(draft.id, 'usr_org_a')).rejects.toBeInstanceOf(
        InvalidEventStateError
      );
    });
  });

  describe('C-F06-02: Estorno de confirmados, cancelamento de pendentes em <=10s e imunidade a respostas tardias do gateway (R08, R11, XF-11)', () => {
    it('transiciona T6 (confirmed -> refunded) e T5/slow-decline (pending -> cancelled) imediatamente e permanece imune após disparo tardio dos cartões 0003 e 0004', async () => {
      const event = await createPublishedEvent({
        name: 'Noite Gateway Tardio E3',
        capacity: 10,
        priceCents: 10000
      });

      // T5: slow approving card 0003 (web participant)
      const t5 = await createPurchase({
        eventId: event.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4000000000000003',
        channel: 'web'
      });

      // T_slow_decline: slow declining card 0004
      const tSlowDecline = await createPurchase({
        eventId: event.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4000000000000004',
        channel: 'web'
      });

      // T6: fast approving card 0001 (web participant)
      const t6 = await createPurchase({
        eventId: event.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4000000000000001',
        channel: 'web'
      });

      // T_declined: fast declining card 0002 (should remain declined, never become refunded or cancelled)
      const tDeclined = await createPurchase({
        eventId: event.id,
        buyerEmail: 'parceiro-recusado@example.com',
        cardNumber: '4000000000000002',
        channel: 'partner'
      });

      // Wait for fast cards (T6 confirmed, T_declined declined) while slow cards remain pending
      await Promise.all([
        waitForTicketStatus(t6.ticketId, 'confirmed'),
        waitForTicketStatus(tDeclined.ticketId, 'declined')
      ]);

      expect((await getTicketById(t5.ticketId))?.status).toBe('pending');
      expect((await getTicketById(tSlowDecline.ticketId))?.status).toBe(
        'pending'
      );

      // Cancel event while slow cards are still pending
      const startedAt = Date.now();
      const result = await cancelEvent(event.id, 'usr_org_a');
      const elapsedMs = Date.now() - startedAt;

      expect(elapsedMs).toBeLessThan(10_000);
      expect(result).toEqual({
        eventId: event.id,
        refundedCount: 1,
        cancelledCount: 2
      });

      // Immediate verification
      expect((await getTicketById(t6.ticketId))?.status).toBe('refunded');
      expect((await getTicketById(t5.ticketId))?.status).toBe('cancelled');
      expect((await getTicketById(tSlowDecline.ticketId))?.status).toBe(
        'cancelled'
      );
      expect((await getTicketById(tDeclined.ticketId))?.status).toBe(
        'declined'
      );

      // Participant UI (/my-tickets) displays translated status labels
      const participant = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );
      const myTicketsRes = await participant.get('/my-tickets');
      expect(myTicketsRes.status).toBe(200);
      expect(myTicketsRes.text).toContain(t6.code);
      expect(myTicketsRes.text).toContain('estornado');
      expect(myTicketsRes.text).toContain(t5.code);
      expect(myTicketsRes.text).toContain('cancelado');

      // Wait strictly past GATEWAY_SLOW_MAX_MS so both 0003 and 0004 timers fire
      await sleep(config.gatewaySlowMaxMs + 300);

      // Late gateway callbacks MUST NOT overwrite cancelled or refunded tickets!
      expect((await getTicketById(t5.ticketId))?.status).toBe('cancelled');
      expect((await getTicketById(tSlowDecline.ticketId))?.status).toBe(
        'cancelled'
      );
      expect((await getTicketById(t6.ticketId))?.status).toBe('refunded');
      expect((await getTicketById(tDeclined.ticketId))?.status).toBe(
        'declined'
      );
    });

    it('mantém consistência atômica sob compras concorrentes simultâneas ao cancelamento (SELECT ... FOR UPDATE)', async () => {
      const event = await createPublishedEvent({
        name: 'Evento Concorrência Cancelamento',
        capacity: 20,
        priceCents: 10000
      });

      const purchaseAttempts = Array.from({ length: 10 }, (_, idx) =>
        createPurchase({
          eventId: event.id,
          buyerEmail: `buyer-${idx}@example.com`,
          cardNumber: '4000000000000003',
          channel: 'partner'
        })
          .then((res) => ({ ok: true as const, res }))
          .catch((err: unknown) => ({ ok: false as const, err }))
      );

      const [cancelResult, ...outcomes] = await Promise.all([
        cancelEvent(event.id, 'usr_org_a'),
        ...purchaseAttempts
      ]);

      const succeeded = outcomes.filter((o) => o.ok);
      const failed = outcomes.filter((o) => !o.ok);

      for (const failure of failed) {
        expect(failure.err).toBeInstanceOf(EventNotAvailableError);
      }

      // Every ticket created before the cancel lock MUST have been transitioned to cancelled
      expect(cancelResult.cancelledCount).toBe(succeeded.length);

      const pendingCount = await pool.query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')",
        [event.id]
      );
      expect(pendingCount.rows[0]?.count).toBe(0);

      await sleep(config.gatewaySlowMaxMs + 300);

      const pendingOrConfirmedAfterSlow = await pool.query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')",
        [event.id]
      );
      expect(pendingOrConfirmedAfterSlow.rows[0]?.count).toBe(0);
    });
  });

  describe('C-F06-03: Integração com API de Parceiros após cancelamento (R11, XF-12)', () => {
    it('remove evento de GET /api/partner/events, retorna 404 event_not_available em compras e expõe cancelled/refunded em GET /api/partner/tickets/:id', async () => {
      const event = await createPublishedEvent({
        name: 'Show Parceiro E3',
        capacity: 10,
        priceCents: 15000
      });

      // Before cancellation: event appears in GET /api/partner/events
      const listBefore = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_API_KEY);
      expect(listBefore.status).toBe(200);
      expect(
        (listBefore.body as Array<{ id: string }>).some(
          (e) => e.id === event.id
        )
      ).toBe(true);

      // Buy T5 (slow 0003) and T6 (fast 0001) through Partner API
      const t5Res = await request(app)
        .post(`/api/partner/events/${event.id}/purchases`)
        .set('X-Api-Key', PARTNER_API_KEY)
        .send({
          buyerEmail: 't5@partner.test',
          cardNumber: '4000000000000003'
        });
      expect(t5Res.status).toBe(202);
      const t5Id = (t5Res.body as { ticketId: string }).ticketId;

      const t6Res = await request(app)
        .post(`/api/partner/events/${event.id}/purchases`)
        .set('X-Api-Key', PARTNER_API_KEY)
        .send({
          buyerEmail: 't6@partner.test',
          cardNumber: '4000000000000001'
        });
      expect(t6Res.status).toBe(202);
      const t6Id = (t6Res.body as { ticketId: string }).ticketId;

      await waitForTicketStatus(t6Id, 'confirmed');
      expect((await getTicketById(t5Id))?.status).toBe('pending');

      // Cancel via Organizer A route
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const cancelRes = await orgA.post(`/organizer/events/${event.id}/cancel`);
      expect(cancelRes.status).toBe(302);

      // 1. GET /api/partner/events omits cancelled event
      const listAfter = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_API_KEY);
      expect(listAfter.status).toBe(200);
      expect(
        (listAfter.body as Array<{ id: string }>).some((e) => e.id === event.id)
      ).toBe(false);

      // 2. POST /api/partner/events/:id/purchases returns 404 {"error":"event_not_available"}
      const buyAfter = await request(app)
        .post(`/api/partner/events/${event.id}/purchases`)
        .set('X-Api-Key', PARTNER_API_KEY)
        .send({
          buyerEmail: 'late@partner.test',
          cardNumber: '4000000000000001'
        });
      expect(buyAfter.status).toBe(404);
      expect(buyAfter.body).toEqual({ error: 'event_not_available' });

      // 3. GET /api/partner/tickets/$T5 -> cancelled, $T6 -> refunded
      const t5Lookup = await request(app)
        .get(`/api/partner/tickets/${t5Id}`)
        .set('X-Api-Key', PARTNER_API_KEY);
      expect(t5Lookup.status).toBe(200);
      expect(t5Lookup.body).toMatchObject({
        ticketId: t5Id,
        eventId: event.id,
        status: 'cancelled',
        checkedIn: false
      });

      const t6Lookup = await request(app)
        .get(`/api/partner/tickets/${t6Id}`)
        .set('X-Api-Key', PARTNER_API_KEY);
      expect(t6Lookup.status).toBe(200);
      expect(t6Lookup.body).toMatchObject({
        ticketId: t6Id,
        eventId: event.id,
        status: 'refunded',
        checkedIn: false
      });

      // Wait past slow gateway timer and re-verify T5 stays cancelled via Partner API
      await sleep(config.gatewaySlowMaxMs + 300);

      const t5LookupLate = await request(app)
        .get(`/api/partner/tickets/${t5Id}`)
        .set('X-Api-Key', PARTNER_API_KEY);
      expect(t5LookupLate.status).toBe(200);
      expect(t5LookupLate.body).toMatchObject({
        ticketId: t5Id,
        eventId: event.id,
        status: 'cancelled',
        checkedIn: false
      });
    });
  });

  describe('C-F06-04: Integração com Check-in e Painel após cancelamento (R05, R10, R11, R12, XF-13)', () => {
    it('retorna "Evento cancelado" no check-in com C6 e exibe painel com Confirmados=0, Pendentes=0, Check-ins=0, Vagas disponíveis=0, Receita=R$ 0,00 e Estornados=1', async () => {
      const event = await createPublishedEvent({
        name: 'Evento Painel e Checkin E3',
        capacity: 10,
        priceCents: 12000
      });

      // T5: slow pending ticket
      const t5 = await createPurchase({
        eventId: event.id,
        buyerEmail: 't5@example.com',
        cardNumber: '4000000000000003',
        channel: 'partner'
      });

      // T6: fast confirmed ticket (code C6)
      const t6 = await createPurchase({
        eventId: event.id,
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1',
        cardNumber: '4000000000000001',
        channel: 'web'
      });

      await waitForTicketStatus(t6.ticketId, 'confirmed');
      expect((await getTicketById(t5.ticketId))?.status).toBe('pending');

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');

      // Cancel E3 via HTTP route
      const cancelRes = await orgA.post(`/organizer/events/${event.id}/cancel`);
      expect(cancelRes.status).toBe(302);

      // Submit C6 (from T6) on check-in -> must display "Evento cancelado"
      const checkinRes = await orgA
        .post(`/organizer/events/${event.id}/checkin`)
        .type('form')
        .send({ code: t6.code });
      expect(checkinRes.status).toBe(200);
      expect(extractTestIdContent(checkinRes.text, 'checkin-message')).toBe(
        'Evento cancelado'
      );

      // Submit T5 code on check-in -> must also display "Evento cancelado"
      const checkinT5Res = await orgA
        .post(`/organizer/events/${event.id}/checkin`)
        .type('form')
        .send({ code: t5.code });
      expect(checkinT5Res.status).toBe(200);
      expect(extractTestIdContent(checkinT5Res.text, 'checkin-message')).toBe(
        'Evento cancelado'
      );

      // Inspect dashboard metrics on GET /organizer/events/:id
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

      // Service-level dashboard verification
      const metrics = await getEventDashboard(event.id);
      expect(metrics).toEqual({
        eventId: event.id,
        capacity: 10,
        status: 'cancelled',
        confirmed: 0,
        pending: 0,
        checkins: 0,
        refunded: 1,
        availableSeats: 0,
        revenueCents: 0,
        revenueFormatted: 'R$ 0,00'
      });
    });

    it('zera Check-ins e Receita mesmo quando havia ingressos confirmados já com check-in antes do cancelamento', async () => {
      const event = await createPublishedEvent({
        name: 'Evento Com Checkin Prévio',
        capacity: 5,
        priceCents: 9000
      });

      const t1 = await createPurchase({
        eventId: event.id,
        buyerEmail: 'a@example.com',
        cardNumber: '4000000000000001',
        channel: 'web'
      });
      const t2 = await createPurchase({
        eventId: event.id,
        buyerEmail: 'b@example.com',
        cardNumber: '4000000000000001',
        channel: 'partner'
      });

      await Promise.all([
        waitForTicketStatus(t1.ticketId, 'confirmed'),
        waitForTicketStatus(t2.ticketId, 'confirmed')
      ]);

      const checkin = await performCheckin(event.id, 'usr_org_a', t1.code);
      expect(checkin.ok).toBe(true);

      await cancelEvent(event.id, 'usr_org_a');

      const metrics = await getEventDashboard(event.id);
      expect(metrics.confirmed).toBe(0);
      expect(metrics.pending).toBe(0);
      expect(metrics.checkins).toBe(0);
      expect(metrics.availableSeats).toBe(0);
      expect(metrics.revenueCents).toBe(0);
      expect(metrics.revenueFormatted).toBe('R$ 0,00');
      expect(metrics.refunded).toBe(2);

      const checkinAfterCancel = await performCheckin(
        event.id,
        'usr_org_a',
        t1.code
      );
      expect(checkinAfterCancel.ok).toBe(false);
      expect(checkinAfterCancel.message).toBe('Evento cancelado');
    });
  });
});
