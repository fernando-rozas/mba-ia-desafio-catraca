import http from 'node:http';
import type { AddressInfo } from 'node:net';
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
import {
  createEvent,
  publishEvent,
  updateEvent
} from '../src/modules/events/service.js';
import { clearPendingGatewayTimers } from '../src/modules/purchases/gateway.js';
import { getTicketById, listUserTickets } from '../src/modules/purchases/service.js';
import type { TicketStatus } from '../src/shared/types.js';
import {
  pool,
  resetAndSeedTestDb,
  setupTestDb,
  teardownTestDb
} from './helpers/db.js';

const PARTNER_KEY = config.partnerApiKey;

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

async function waitForTicketStatusViaApi(
  app: ReturnType<typeof createApp>,
  ticketId: string,
  expectedStatus: TicketStatus,
  timeoutMs = 3000
): Promise<{
  ticketId: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
}> {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = 'unknown';

  while (Date.now() < deadline) {
    const res = await request(app)
      .get(`/api/partner/tickets/${ticketId}`)
      .set('X-Api-Key', PARTNER_KEY);

    if (res.status === 200) {
      const body = res.body as {
        ticketId: string;
        code: string;
        eventId: string;
        status: TicketStatus;
        checkedIn: boolean;
      };
      lastStatus = body.status;
      if (body.status === expectedStatus) {
        return body;
      }
    }
    await sleep(25);
  }

  throw new Error(
    `Timed out waiting for ticket ${ticketId} via partner API to reach "${expectedStatus}" (last: "${lastStatus}")`
  );
}

async function createPublishedEvent(overrides?: {
  name?: string;
  capacity?: number;
  priceCents?: number;
  organizerId?: string;
}) {
  const organizerId = overrides?.organizerId ?? 'usr_org_a';
  const draft = await createEvent(organizerId, {
    name: overrides?.name ?? 'Show Parceiro Catraca',
    startsAt: futureDateInput(20),
    location: 'Bar do Centro',
    capacity: overrides?.capacity ?? 10,
    priceCents: overrides?.priceCents ?? 10000
  });
  return publishEvent(draft.id, organizerId);
}

async function withRunningServer<T>(
  app: ReturnType<typeof createApp>,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('F04 — API de Parceiros', () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    clearPendingGatewayTimers();
    await resetAndSeedTestDb();
  });

  afterEach(() => {
    clearPendingGatewayTimers();
  });

  afterAll(async () => {
    clearPendingGatewayTimers();
    await teardownTestDb();
  });

  describe('C-F04-01 / XF-04: Autenticação X-Api-Key nas 3 rotas', () => {
    it('retorna 401 {"error":"unauthorized"} sem header ou com chave inválida nas 3 rotas, inclusive com JSON malformado', async () => {
      // GET /api/partner/events
      const getEventsMissing = await request(app).get('/api/partner/events');
      expect(getEventsMissing.status).toBe(401);
      expect(getEventsMissing.body).toEqual({ error: 'unauthorized' });

      const getEventsInvalid = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', 'errada');
      expect(getEventsInvalid.status).toBe(401);
      expect(getEventsInvalid.body).toEqual({ error: 'unauthorized' });

      // POST /api/partner/events/:eventId/purchases (valid JSON, no key / bad key)
      const postPurchaseMissing = await request(app)
        .post('/api/partner/events/evt_x/purchases')
        .send({
          buyerEmail: 'buyer@example.com',
          cardNumber: '4000000000000001'
        });
      expect(postPurchaseMissing.status).toBe(401);
      expect(postPurchaseMissing.body).toEqual({ error: 'unauthorized' });

      const postPurchaseInvalidKey = await request(app)
        .post('/api/partner/events/evt_x/purchases')
        .set('X-Api-Key', 'errada')
        .send({
          buyerEmail: 'buyer@example.com',
          cardNumber: '4000000000000001'
        });
      expect(postPurchaseInvalidKey.status).toBe(401);
      expect(postPurchaseInvalidKey.body).toEqual({ error: 'unauthorized' });

      // POST with malformed JSON MUST still return 401 before JSON parsing
      const postMalformedNoKey = await request(app)
        .post('/api/partner/events/evt_x/purchases')
        .set('Content-Type', 'application/json')
        .send('{"buyerEmail":');
      expect(postMalformedNoKey.status).toBe(401);
      expect(postMalformedNoKey.body).toEqual({ error: 'unauthorized' });

      const postMalformedBadKey = await request(app)
        .post('/api/partner/events/evt_x/purchases')
        .set('X-Api-Key', 'errada')
        .set('Content-Type', 'application/json')
        .send('{not valid json');
      expect(postMalformedBadKey.status).toBe(401);
      expect(postMalformedBadKey.body).toEqual({ error: 'unauthorized' });

      // GET /api/partner/tickets/:ticketId
      const getTicketMissing = await request(app).get(
        '/api/partner/tickets/tkt_x'
      );
      expect(getTicketMissing.status).toBe(401);
      expect(getTicketMissing.body).toEqual({ error: 'unauthorized' });

      const getTicketInvalid = await request(app)
        .get('/api/partner/tickets/tkt_x')
        .set('X-Api-Key', 'errada');
      expect(getTicketInvalid.status).toBe(401);
      expect(getTicketInvalid.body).toEqual({ error: 'unauthorized' });
    });
  });

  describe('C-F04-02 / XF-05: Listagem de eventos publicados com contrato exato e availableSeats', () => {
    it('oculta eventos draft e cancelled e expõe apenas published com campos exatos', async () => {
      const draft = await createEvent('usr_org_a', {
        name: 'Evento Rascunho',
        startsAt: futureDateInput(12),
        location: 'Sala Rascunho',
        capacity: 15,
        priceCents: 8500
      });

      const cancelledDraft = await createEvent('usr_org_b', {
        name: 'Evento Cancelado',
        startsAt: futureDateInput(14),
        location: 'Sala Cancelada',
        capacity: 20,
        priceCents: 9000
      });
      await publishEvent(cancelledDraft.id, 'usr_org_b');
      await pool.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [
        cancelledDraft.id
      ]);

      // Neither draft nor cancelled should appear
      const beforePublish = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_KEY);
      expect(beforePublish.status).toBe(200);
      expect(beforePublish.body).toEqual([]);

      // Publish draft -> now appears with exact contract shape
      const published = await publishEvent(draft.id, 'usr_org_a');
      const afterPublish = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_KEY);

      expect(afterPublish.status).toBe(200);
      expect(afterPublish.body).toEqual([
        {
          id: published.id,
          name: 'Evento Rascunho',
          startsAt: published.startsAt.toISOString(),
          priceCents: 8500,
          availableSeats: 15
        }
      ]);

      const firstItem = (afterPublish.body as Array<Record<string, unknown>>)[0]!;
      expect(Object.keys(firstItem).sort()).toEqual([
        'availableSeats',
        'id',
        'name',
        'priceCents',
        'startsAt'
      ]);

      // Updating capacity & price in F02 is reflected immediately in partner API
      const edited = await updateEvent(published.id, 'usr_org_a', {
        name: 'Evento Atualizado',
        startsAt: published.startsAt,
        location: published.location,
        capacity: 25,
        priceCents: 12500
      });

      const afterEdit = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_KEY);
      expect(afterEdit.status).toBe(200);
      expect(afterEdit.body).toEqual([
        {
          id: edited.id,
          name: 'Evento Atualizado',
          startsAt: edited.startsAt.toISOString(),
          priceCents: 12500,
          availableSeats: 25
        }
      ]);
    });
  });

  describe('C-F04-03: Ordem estrita de erros da compra (422 -> 404 -> 409 -> 202)', () => {
    it('valida 422 invalid_request antes de 404 event_not_available, 409 sold_out e 202 pending', async () => {
      // 1) 422 invalid_request even for a nonexistent eventId
      const invalidPayloads: unknown[] = [
        {},
        { buyerEmail: 'buyer@example.com' },
        { cardNumber: '4000000000000001' },
        { buyerEmail: 'not-an-email', cardNumber: '4000000000000001' },
        { buyerEmail: '   ', cardNumber: '4000000000000001' },
        { buyerEmail: 'buyer@example.com', cardNumber: '123' },
        { buyerEmail: 'buyer@example.com', cardNumber: '400000000000000' }, // 15 digits
        { buyerEmail: 'buyer@example.com', cardNumber: '40000000000000001' }, // 17 digits
        { buyerEmail: 'buyer@example.com', cardNumber: '400000000000000a' },
        { buyerEmail: 'buyer@example.com', cardNumber: ' 4000000000000001 ' },
        { buyerEmail: 'buyer@example.com', cardNumber: 4000000000000001 }
      ];

      for (const payload of invalidPayloads) {
        const res = await request(app)
          .post('/api/partner/events/evt_inexistente/purchases')
          .set('X-Api-Key', PARTNER_KEY)
          .send(payload as object);
        expect(res.status).toBe(422);
        expect(res.body).toEqual({ error: 'invalid_request' });
      }

      // Malformed JSON with valid X-Api-Key -> 422 invalid_request
      const badJsonRes = await request(app)
        .post('/api/partner/events/evt_inexistente/purchases')
        .set('X-Api-Key', PARTNER_KEY)
        .set('Content-Type', 'application/json')
        .send('{"buyerEmail": "a@b.com",');
      expect(badJsonRes.status).toBe(422);
      expect(badJsonRes.body).toEqual({ error: 'invalid_request' });

      // JSON array instead of plain object -> 422 invalid_request
      const arrayBodyRes = await request(app)
        .post('/api/partner/events/evt_inexistente/purchases')
        .set('X-Api-Key', PARTNER_KEY)
        .set('Content-Type', 'application/json')
        .send('[]');
      expect(arrayBodyRes.status).toBe(422);
      expect(arrayBodyRes.body).toEqual({ error: 'invalid_request' });

      // 2) 404 event_not_available for nonexistent, draft, and cancelled events
      const validPayload = {
        buyerEmail: 'partner.buyer@example.com',
        cardNumber: '4000000000000001'
      };

      const nonexistentRes = await request(app)
        .post('/api/partner/events/evt_nao_existe/purchases')
        .set('X-Api-Key', PARTNER_KEY)
        .send(validPayload);
      expect(nonexistentRes.status).toBe(404);
      expect(nonexistentRes.body).toEqual({ error: 'event_not_available' });

      const draft = await createEvent('usr_org_a', {
        name: 'Evento Draft Parceiro',
        startsAt: futureDateInput(10),
        location: 'Bar Draft',
        capacity: 5,
        priceCents: 5000
      });
      const draftRes = await request(app)
        .post(`/api/partner/events/${draft.id}/purchases`)
        .set('X-Api-Key', PARTNER_KEY)
        .send(validPayload);
      expect(draftRes.status).toBe(404);
      expect(draftRes.body).toEqual({ error: 'event_not_available' });

      const cancelled = await createPublishedEvent({
        name: 'Evento Cancelado Compra',
        capacity: 5,
        priceCents: 5000
      });
      await pool.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [
        cancelled.id
      ]);
      const cancelledRes = await request(app)
        .post(`/api/partner/events/${cancelled.id}/purchases`)
        .set('X-Api-Key', PARTNER_KEY)
        .send(validPayload);
      expect(cancelledRes.status).toBe(404);
      expect(cancelledRes.body).toEqual({ error: 'event_not_available' });

      // 3) 202 pending on available published event, then 409 sold_out when full
      const singleSeatEvent = await createPublishedEvent({
        name: 'Evento Lotação 1',
        capacity: 1,
        priceCents: 9900
      });

      const okRes = await request(app)
        .post(`/api/partner/events/${singleSeatEvent.id}/purchases`)
        .set('X-Api-Key', PARTNER_KEY)
        .send(validPayload);
      expect(okRes.status).toBe(202);
      expect(Object.keys(okRes.body as Record<string, unknown>).sort()).toEqual([
        'code',
        'status',
        'ticketId'
      ]);
      expect(okRes.body).toMatchObject({
        status: 'pending'
      });
      const body = okRes.body as { ticketId: string; code: string; status: string };
      expect(body.ticketId).toMatch(/^tkt_/);
      expect(body.code).toMatch(/^[A-Z2-9]{8}$/);

      // XF-06: storefront immediately reflects "Ingressos esgotados"
      const storefrontRes = await request(app).get('/');
      expect(storefrontRes.status).toBe(200);
      expect(storefrontRes.text).toContain('Evento Lotação 1');
      expect(storefrontRes.text).toContain('Ingressos esgotados');

      // Second purchase -> 409 sold_out
      const soldOutRes = await request(app)
        .post(`/api/partner/events/${singleSeatEvent.id}/purchases`)
        .set('X-Api-Key', PARTNER_KEY)
        .send(validPayload);
      expect(soldOutRes.status).toBe(409);
      expect(soldOutRes.body).toEqual({ error: 'sold_out' });

      // Verify stored ticket metadata
      const stored = await getTicketById(body.ticketId);
      expect(stored).toEqual({
        ticketId: body.ticketId,
        code: body.code,
        eventId: singleSeatEvent.id,
        status: 'pending',
        checkedIn: false,
        pricePaidCents: 9900,
        channel: 'partner',
        buyerEmail: 'partner.buyer@example.com',
        userId: null
      });
    });
  });

  describe('C-F04-04 / XF-06: Consulta de ingressos de qualquer canal e 404 ticket_not_found', () => {
    it('retorna 200 com contrato exato para ingressos partner e web, e 404 para inexistente', async () => {
      const missingRes = await request(app)
        .get('/api/partner/tickets/tkt_nao_existe')
        .set('X-Api-Key', PARTNER_KEY);
      expect(missingRes.status).toBe(404);
      expect(missingRes.body).toEqual({ error: 'ticket_not_found' });

      const evt = await createPublishedEvent({
        name: 'Evento Multi-Canal',
        capacity: 5,
        priceCents: 11000
      });

      // 1) Partner channel purchase
      const partnerBuy = await request(app)
        .post(`/api/partner/events/${evt.id}/purchases`)
        .set('X-Api-Key', PARTNER_KEY)
        .send({
          buyerEmail: 'parceiro@example.com',
          cardNumber: '4000000000000001'
        });
      expect(partnerBuy.status).toBe(202);
      const partnerBody = partnerBuy.body as {
        ticketId: string;
        code: string;
        status: string;
      };

      const partnerLookupImmediate = await request(app)
        .get(`/api/partner/tickets/${partnerBody.ticketId}`)
        .set('X-Api-Key', PARTNER_KEY);
      expect(partnerLookupImmediate.status).toBe(200);
      expect(
        Object.keys(partnerLookupImmediate.body as Record<string, unknown>).sort()
      ).toEqual(['checkedIn', 'code', 'eventId', 'status', 'ticketId']);
      expect(partnerLookupImmediate.body).toEqual({
        ticketId: partnerBody.ticketId,
        code: partnerBody.code,
        eventId: evt.id,
        status: 'pending',
        checkedIn: false
      });

      // 2) Storefront (web) channel purchase
      const agent = request.agent(app);
      const loginRes = await agent.post('/login').type('form').send({
        email: 'participante@catraca.local',
        password: 'Participante123!'
      });
      expect(loginRes.status).toBe(302);

      const webBuy = await agent
        .post(`/events/${evt.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(webBuy.status).toBe(302);

      const webTickets = await listUserTickets('usr_part_1');
      expect(webTickets).toHaveLength(1);
      const webTicket = webTickets[0]!;

      const webLookupViaPartner = await request(app)
        .get(`/api/partner/tickets/${webTicket.ticketId}`)
        .set('X-Api-Key', PARTNER_KEY);
      expect(webLookupViaPartner.status).toBe(200);
      expect(webLookupViaPartner.body).toEqual({
        ticketId: webTicket.ticketId,
        code: webTicket.code,
        eventId: evt.id,
        status: 'pending',
        checkedIn: false
      });

      // Both transition to confirmed and remain readable via partner API
      const [partnerConfirmed, webConfirmed] = await Promise.all([
        waitForTicketStatusViaApi(app, partnerBody.ticketId, 'confirmed'),
        waitForTicketStatusViaApi(app, webTicket.ticketId, 'confirmed')
      ]);

      expect(partnerConfirmed.checkedIn).toBe(false);
      expect(webConfirmed.checkedIn).toBe(false);
    });
  });

  describe('C-F04-05 / XF-06: Gateway assíncrono e liberação de vagas via API', () => {
    it('0001 confirma e mantém vaga; 0002, 9999 e 0004 ocupam vaga enquanto pending e liberam ao virar declined', async () => {
      const evt = await createPublishedEvent({
        name: 'Evento Gateway API',
        capacity: 3,
        priceCents: 7500
      });

      const [resApprove, resDeclineFast, resDeclineOther] = await Promise.all([
        request(app)
          .post(`/api/partner/events/${evt.id}/purchases`)
          .set('X-Api-Key', PARTNER_KEY)
          .send({
            buyerEmail: 'ok@example.com',
            cardNumber: '4000000000000001'
          }),
        request(app)
          .post(`/api/partner/events/${evt.id}/purchases`)
          .set('X-Api-Key', PARTNER_KEY)
          .send({
            buyerEmail: 'decline2@example.com',
            cardNumber: '4000000000000002'
          }),
        request(app)
          .post(`/api/partner/events/${evt.id}/purchases`)
          .set('X-Api-Key', PARTNER_KEY)
          .send({
            buyerEmail: 'decline9999@example.com',
            cardNumber: '5555111122229999'
          })
      ]);

      expect(resApprove.status).toBe(202);
      expect(resDeclineFast.status).toBe(202);
      expect(resDeclineOther.status).toBe(202);

      // All 3 seats immediately occupied while pending
      const listWhilePending = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_KEY);
      expect(listWhilePending.status).toBe(200);
      expect(
        (listWhilePending.body as Array<{ id: string; availableSeats: number }>).find(
          (e) => e.id === evt.id
        )?.availableSeats
      ).toBe(0);

      const approveId = (resApprove.body as { ticketId: string }).ticketId;
      const declineFastId = (resDeclineFast.body as { ticketId: string }).ticketId;
      const declineOtherId = (resDeclineOther.body as { ticketId: string }).ticketId;

      await Promise.all([
        waitForTicketStatusViaApi(app, approveId, 'confirmed'),
        waitForTicketStatusViaApi(app, declineFastId, 'declined'),
        waitForTicketStatusViaApi(app, declineOtherId, 'declined')
      ]);

      // 2 declined tickets released their seats -> availableSeats === 2
      const listAfterFast = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_KEY);
      expect(
        (listAfterFast.body as Array<{ id: string; availableSeats: number }>).find(
          (e) => e.id === evt.id
        )?.availableSeats
      ).toBe(2);

      // Slow decline (0004): occupies seat while pending, then releases when declined
      const resDeclineSlow = await request(app)
        .post(`/api/partner/events/${evt.id}/purchases`)
        .set('X-Api-Key', PARTNER_KEY)
        .send({
          buyerEmail: 'decline4@example.com',
          cardNumber: '4000000000000004'
        });
      expect(resDeclineSlow.status).toBe(202);
      const declineSlowId = (resDeclineSlow.body as { ticketId: string }).ticketId;

      const listDuringSlow = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_KEY);
      expect(
        (listDuringSlow.body as Array<{ id: string; availableSeats: number }>).find(
          (e) => e.id === evt.id
        )?.availableSeats
      ).toBe(1);

      await waitForTicketStatusViaApi(
        app,
        declineSlowId,
        'declined',
        config.gatewaySlowMaxMs + 1500
      );

      const listAfterSlow = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', PARTNER_KEY);
      expect(
        (listAfterSlow.body as Array<{ id: string; availableSeats: number }>).find(
          (e) => e.id === evt.id
        )?.availableSeats
      ).toBe(2);
    });
  });

  describe('C-F04-06 / XF-06: Concorrência HTTP — 2 rodadas de 30 POSTs simultâneos em lotação 5', () => {
    it('garante exatamente 5x HTTP 202 e 25x HTTP 409 sold_out em 2 rodadas, com 5 confirmados e availableSeats 0', async () => {
      await withRunningServer(app, async (baseUrl) => {
        for (let round = 1; round <= 2; round += 1) {
          const evt = await createPublishedEvent({
            name: `Concorrência API Rodada ${round}`,
            capacity: 5,
            priceCents: 10000
          });

          const requests = Array.from({ length: 30 }, (_, idx) =>
            fetch(`${baseUrl}/api/partner/events/${evt.id}/purchases`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Api-Key': PARTNER_KEY
              },
              body: JSON.stringify({
                buyerEmail: `partner-r${round}-${idx}@example.com`,
                cardNumber: '4000000000000001'
              })
            }).then(async (response) => ({
              status: response.status,
              body: (await response.json()) as Record<string, unknown>
            }))
          );

          const responses = await Promise.all(requests);
          const accepted = responses.filter((r) => r.status === 202);
          const soldOut = responses.filter((r) => r.status === 409);

          expect(accepted, `round ${round} HTTP 202 count`).toHaveLength(5);
          expect(soldOut, `round ${round} HTTP 409 count`).toHaveLength(25);

          for (const conflict of soldOut) {
            expect(conflict.body).toEqual({ error: 'sold_out' });
          }

          const ticketIds = accepted.map((r) => String(r.body.ticketId));
          const codes = accepted.map((r) => String(r.body.code));
          expect(new Set(ticketIds).size).toBe(5);
          expect(new Set(codes).size).toBe(5);

          for (const item of accepted) {
            expect(item.body.status).toBe('pending');
          }

          // Wait for all 5 tickets to confirm via gateway
          const confirmedTickets = await Promise.all(
            ticketIds.map((ticketId) =>
              waitForTicketStatusViaApi(app, ticketId, 'confirmed')
            )
          );
          expect(confirmedTickets).toHaveLength(5);
          for (const confirmed of confirmedTickets) {
            expect(confirmed.status).toBe('confirmed');
            expect(confirmed.eventId).toBe(evt.id);
            expect(confirmed.checkedIn).toBe(false);
          }

          // Check availableSeats === 0 via GET /api/partner/events
          const eventsRes = await fetch(`${baseUrl}/api/partner/events`, {
            headers: { 'X-Api-Key': PARTNER_KEY }
          });
          expect(eventsRes.status).toBe(200);
          const eventsList = (await eventsRes.json()) as Array<{
            id: string;
            availableSeats: number;
          }>;
          const matchingEvent = eventsList.find((e) => e.id === evt.id);
          expect(matchingEvent?.availableSeats).toBe(0);

          // Check DB integrity: exactly 5 confirmed partner tickets
          const dbRes = await pool.query<{ total: number }>(
            `SELECT COUNT(*)::int AS total
             FROM tickets
             WHERE event_id = $1 AND status = 'confirmed' AND channel = 'partner'`,
            [evt.id]
          );
          expect(dbRes.rows[0]?.total).toBe(5);
        }
      });
    });
  });
});
