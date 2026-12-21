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
import { registerStorefrontPurchaseSlot } from '../src/modules/events/extensions.js';
import {
  createEvent,
  getEventById,
  publishEvent,
  updateEvent
} from '../src/modules/events/service.js';
import {
  clearPendingGatewayTimers,
  getPendingGatewayTimerCount,
  isValidCardNumber,
  resolveGatewayBehavior
} from '../src/modules/purchases/gateway.js';
import {
  createPurchase,
  EventNotAvailableError,
  getTicketById,
  InvalidCardError,
  listUserTickets,
  SoldOutError
} from '../src/modules/purchases/service.js';
import { renderStorefrontPurchaseSlot } from '../src/modules/purchases/views.js';
import { ValidationError } from '../src/shared/errors.js';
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
    name: overrides?.name ?? 'Show Acústico Catraca',
    startsAt: futureDateInput(20),
    location: 'Bar da Esquina',
    capacity: overrides?.capacity ?? 10,
    priceCents: overrides?.priceCents ?? 10000
  });
  return publishEvent(created.id, organizerId);
}

describe('F03 — Motor de Compras, Concorrência e Gateway Simulado', () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    clearPendingGatewayTimers();
    registerStorefrontPurchaseSlot(renderStorefrontPurchaseSlot);
    await resetAndSeedTestDb();
  });

  afterEach(() => {
    clearPendingGatewayTimers();
  });

  afterAll(async () => {
    clearPendingGatewayTimers();
    await teardownTestDb();
  });

  describe('Gateway Simulado: validação de cartão e resolução de comportamento', () => {
    it('valida estritamente 16 dígitos numéricos', () => {
      expect(isValidCardNumber('4000000000000001')).toBe(true);
      expect(isValidCardNumber('0000000000000000')).toBe(true);
      expect(isValidCardNumber('123')).toBe(false);
      expect(isValidCardNumber('400000000000000')).toBe(false); // 15 digits
      expect(isValidCardNumber('40000000000000001')).toBe(false); // 17 digits
      expect(isValidCardNumber('4000 0000 0000 0001')).toBe(false);
      expect(isValidCardNumber('400000000000000a')).toBe(false);
      expect(isValidCardNumber('')).toBe(false);
    });

    it('mapeia corretamente finais 0001, 0002, 0003, 0004 e demais finais', () => {
      expect(resolveGatewayBehavior('4000000000000001')).toEqual({
        finalStatus: 'confirmed',
        minMs: config.gatewayFastMinMs,
        maxMs: config.gatewayFastMaxMs
      });

      expect(resolveGatewayBehavior('4000000000000002')).toEqual({
        finalStatus: 'declined',
        minMs: config.gatewayFastMinMs,
        maxMs: config.gatewayFastMaxMs
      });

      expect(resolveGatewayBehavior('4000000000000003')).toEqual({
        finalStatus: 'confirmed',
        minMs: config.gatewaySlowMinMs,
        maxMs: config.gatewaySlowMaxMs
      });

      expect(resolveGatewayBehavior('4000000000000004')).toEqual({
        finalStatus: 'declined',
        minMs: config.gatewaySlowMinMs,
        maxMs: config.gatewaySlowMaxMs
      });

      expect(resolveGatewayBehavior('4000000000009999')).toEqual({
        finalStatus: 'declined',
        minMs: config.gatewayFastMinMs,
        maxMs: config.gatewayFastMaxMs
      });
    });

    it('respeita defaults reais (2-5s / 30-40s) quando env vars não estão definidas', () => {
      const savedFastMin = process.env.GATEWAY_FAST_MIN_MS;
      const savedFastMax = process.env.GATEWAY_FAST_MAX_MS;
      const savedSlowMin = process.env.GATEWAY_SLOW_MIN_MS;
      const savedSlowMax = process.env.GATEWAY_SLOW_MAX_MS;

      try {
        delete process.env.GATEWAY_FAST_MIN_MS;
        delete process.env.GATEWAY_FAST_MAX_MS;
        delete process.env.GATEWAY_SLOW_MIN_MS;
        delete process.env.GATEWAY_SLOW_MAX_MS;

        expect(resolveGatewayBehavior('4000000000000001')).toEqual({
          finalStatus: 'confirmed',
          minMs: 2000,
          maxMs: 5000
        });
        expect(resolveGatewayBehavior('4000000000000003')).toEqual({
          finalStatus: 'confirmed',
          minMs: 30000,
          maxMs: 40000
        });
      } finally {
        if (savedFastMin !== undefined) {
          process.env.GATEWAY_FAST_MIN_MS = savedFastMin;
        }
        if (savedFastMax !== undefined) {
          process.env.GATEWAY_FAST_MAX_MS = savedFastMax;
        }
        if (savedSlowMin !== undefined) {
          process.env.GATEWAY_SLOW_MIN_MS = savedSlowMin;
        }
        if (savedSlowMax !== undefined) {
          process.env.GATEWAY_SLOW_MAX_MS = savedSlowMax;
        }
      }
    });
  });

  describe('C-F03-01: Compra na vitrine, status pendente -> confirmado e isolamento em Meus ingressos (R05, R06, R08, R09, XF-02)', () => {
    it('vitrine exibe link de login/cadastro para visitante e formulário de compra para participante', async () => {
      const evt = await createPublishedEvent({
        name: 'Noite de Jazz',
        capacity: 5,
        priceCents: 8000
      });

      const visitorRes = await request(app).get('/');
      expect(visitorRes.status).toBe(200);
      expect(visitorRes.text).toContain('/login');
      expect(visitorRes.text).toContain('/signup');
      expect(visitorRes.text).not.toContain(`/events/${evt.id}/purchase`);

      const part = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );
      const partHome = await part.get('/');
      expect(partHome.status).toBe(200);
      expect(partHome.text).toContain(`action="/events/${evt.id}/purchase"`);
      expect(partHome.text).toContain('name="cardNumber"');
      expect(partHome.text).toContain('Comprar ingresso');
      expect(partHome.text).toContain('href="/my-tickets"');
    });

    it('compra na vitrine responde imediatamente como pendente, ocupa vaga, confirma com 0001 e isola ingressos por participante (XF-02)', async () => {
      const evt = await createPublishedEvent({
        name: 'Show de Rock',
        capacity: 3,
        priceCents: 12000
      });

      const part1 = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );

      const buyRes = await part1
        .post(`/events/${evt.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });

      expect(buyRes.status).toBe(302);
      expect(buyRes.headers.location).toMatch(
        /^\/my-tickets\?purchased=[A-Z2-9]{8}$/
      );

      const purchasedCode = new URL(
        `http://localhost${buyRes.headers.location}`
      ).searchParams.get('purchased');
      expect(purchasedCode).toBeTruthy();

      // Immediate check: pending status, seat occupied immediately (R05, R06)
      const ticketsImmediately = await listUserTickets('usr_part_1');
      expect(ticketsImmediately).toHaveLength(1);
      const ticket = ticketsImmediately[0]!;
      expect(ticket.code).toBe(purchasedCode);
      expect(ticket.status).toBe('pending');
      expect(ticket.eventName).toBe('Show de Rock');
      expect(ticket.pricePaidCents).toBe(12000);
      expect(ticket.checkedIn).toBe(false);

      const lookupImmediate = await getTicketById(ticket.ticketId);
      expect(lookupImmediate).toEqual({
        ticketId: ticket.ticketId,
        code: ticket.code,
        eventId: evt.id,
        status: 'pending',
        checkedIn: false,
        pricePaidCents: 12000,
        channel: 'web',
        buyerEmail: 'participante@catraca.local',
        userId: 'usr_part_1'
      });

      const evtWhilePending = await getEventById(evt.id);
      expect(evtWhilePending?.occupiedSeats).toBe(1);
      expect(evtWhilePending?.availableSeats).toBe(2);

      const myTicketsImmediate = await part1.get(buyRes.headers.location);
      expect(myTicketsImmediate.status).toBe(200);
      expect(myTicketsImmediate.text).toContain('Meus ingressos');
      expect(myTicketsImmediate.text).toContain('Show de Rock');
      expect(myTicketsImmediate.text).toContain('pendente');
      expect(myTicketsImmediate.text).toContain(ticket.code);

      // After gateway delay, ticket becomes confirmed and seat remains occupied
      await waitForTicketStatus(ticket.ticketId, 'confirmed');

      const myTicketsAfter = await part1.get('/my-tickets');
      expect(myTicketsAfter.status).toBe(200);
      expect(myTicketsAfter.text).toContain('Show de Rock');
      expect(myTicketsAfter.text).toContain('confirmado');
      expect(myTicketsAfter.text).toContain(ticket.code);

      const evtAfterConfirm = await getEventById(evt.id);
      expect(evtAfterConfirm?.occupiedSeats).toBe(1);
      expect(evtAfterConfirm?.availableSeats).toBe(2);

      // XF-02: Second participant does NOT see first participant's ticket
      const part2 = request.agent(app);
      const signupRes = await part2.post('/signup').type('form').send({
        name: 'Outro Participante',
        email: 'outro@exemplo.com',
        password: 'SenhaValida123'
      });
      expect(signupRes.status).toBe(302);

      const part2TicketsPage = await part2.get('/my-tickets');
      expect(part2TicketsPage.status).toBe(200);
      expect(part2TicketsPage.text).not.toContain(ticket.code);
      expect(part2TicketsPage.text).not.toContain('Show de Rock');
      expect(part2TicketsPage.text).toContain('Você ainda não comprou nenhum ingresso');

      // Access control: visitor redirected to /login, organizer gets 403
      const visitorMyTickets = await request(app).get('/my-tickets');
      expect(visitorMyTickets.status).toBe(302);
      expect(visitorMyTickets.headers.location).toBe('/login');

      const visitorPurchase = await request(app)
        .post(`/events/${evt.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(visitorPurchase.status).toBe(302);
      expect(visitorPurchase.headers.location).toBe('/login');

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const orgMyTickets = await orgA.get('/my-tickets');
      expect(orgMyTickets.status).toBe(403);

      const orgPurchase = await orgA
        .post(`/events/${evt.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(orgPurchase.status).toBe(403);
    });

    it('exibe todos os rótulos de status em português (pendente, confirmado, recusado, cancelado, estornado) em Meus ingressos', async () => {
      const evt = await createPublishedEvent({
        name: 'Festival de Status',
        capacity: 10,
        priceCents: 5000
      });

      const statuses: Array<{ status: TicketStatus; label: string; code: string }> = [
        { status: 'pending', label: 'pendente', code: 'CODEPEND' },
        { status: 'confirmed', label: 'confirmado', code: 'CODECONF' },
        { status: 'declined', label: 'recusado', code: 'CODEDECL' },
        { status: 'cancelled', label: 'cancelado', code: 'CODECANC' },
        { status: 'refunded', label: 'estornado', code: 'CODEREFU' }
      ];

      for (let i = 0; i < statuses.length; i += 1) {
        const item = statuses[i]!;
        await pool.query(
          `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in, channel)
           VALUES ($1, $2, 'usr_part_1', 'participante@catraca.local', $3, $4, 5000, FALSE, 'web')`,
          [`tkt_lbl_${i}`, evt.id, item.code, item.status]
        );
      }

      const part = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );
      const res = await part.get('/my-tickets');
      expect(res.status).toBe(200);
      for (const item of statuses) {
        expect(res.text).toContain(item.label);
        expect(res.text).toContain(item.code);
      }
    });
  });

  describe('C-F03-02: Cartão inválido rejeitado antes de criar ingresso (R06)', () => {
    it('rejeita cartão fora de 16 dígitos na vitrine (400) e no serviço (InvalidCardError 422) sem criar ingresso nem alterar vagas', async () => {
      const evt = await createPublishedEvent({
        name: 'Workshop TypeScript',
        capacity: 4,
        priceCents: 9000
      });

      const part = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );

      const invalidCards = [
        '123',
        '400000000000000',
        '40000000000000001',
        '4000 0000 0000 0001',
        '400000000000000x',
        ''
      ];

      for (const cardNumber of invalidCards) {
        const res = await part
          .post(`/events/${evt.id}/purchase`)
          .type('form')
          .send({ cardNumber });
        expect(res.status).toBe(400);
        expect(res.text).toContain('16 dígitos');
      }

      // Service validates card BEFORE checking DB event availability
      await expect(
        createPurchase({
          eventId: 'evt_inexistente',
          buyerEmail: 'a@b.com',
          cardNumber: '123',
          userId: null,
          channel: 'partner'
        })
      ).rejects.toBeInstanceOf(InvalidCardError);

      const countRes = await pool.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM tickets WHERE event_id = $1',
        [evt.id]
      );
      expect(countRes.rows[0]?.total).toBe(0);

      const updatedEvt = await getEventById(evt.id);
      expect(updatedEvt?.availableSeats).toBe(4);
      expect(getPendingGatewayTimerCount()).toBe(0);
    });

    it('rejeita compra em evento rascunho ou inexistente com EventNotAvailableError (404)', async () => {
      const draft = await createEvent('usr_org_a', {
        name: 'Evento Rascunho',
        startsAt: futureDateInput(12),
        location: 'Sala 1',
        capacity: 10,
        priceCents: 5000
      });

      await expect(
        createPurchase({
          eventId: draft.id,
          buyerEmail: 'buyer@exemplo.com',
          cardNumber: '4000000000000001',
          userId: null,
          channel: 'partner'
        })
      ).rejects.toBeInstanceOf(EventNotAvailableError);

      const part = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );
      const draftRes = await part
        .post(`/events/${draft.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(draftRes.status).toBe(404);

      const missingRes = await part
        .post('/events/evt_nao_existe/purchase')
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(missingRes.status).toBe(404);
    });
  });

  describe('C-F03-03: Comportamento do gateway (0002, 0003, 0004 e outros finais) e liberação de vaga (R05, R08)', () => {
    it('cartões final 0002 e 9999 ocupam vaga enquanto pendentes e liberam vaga ao serem recusados', async () => {
      const evt = await createPublishedEvent({
        name: 'Stand-up Comedy',
        capacity: 2,
        priceCents: 6000
      });

      const t1 = await createPurchase({
        eventId: evt.id,
        buyerEmail: 'participante@catraca.local',
        cardNumber: '4000000000000002',
        userId: 'usr_part_1',
        channel: 'web'
      });

      const t2 = await createPurchase({
        eventId: evt.id,
        buyerEmail: 'participante@catraca.local',
        cardNumber: '5555111122229999',
        userId: 'usr_part_1',
        channel: 'web'
      });

      // Immediately occupied: 0 available seats
      const whilePending = await getEventById(evt.id);
      expect(whilePending?.occupiedSeats).toBe(2);
      expect(whilePending?.availableSeats).toBe(0);

      // Wait for fast declines
      await Promise.all([
        waitForTicketStatus(t1.ticketId, 'declined'),
        waitForTicketStatus(t2.ticketId, 'declined')
      ]);

      // Seats released back to full capacity
      const afterDecline = await getEventById(evt.id);
      expect(afterDecline?.occupiedSeats).toBe(0);
      expect(afterDecline?.availableSeats).toBe(2);

      // UI shows "recusado" in /my-tickets
      const part = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );
      const myTickets = await part.get('/my-tickets');
      expect(myTickets.status).toBe(200);
      expect(myTickets.text).toContain('recusado');
      expect(myTickets.text).toContain(t1.code);
      expect(myTickets.text).toContain(t2.code);
    });

    it('cartão 0003 confirma após atraso lento e cartão 0004 recusa após atraso lento liberando a vaga', async () => {
      const evt = await createPublishedEvent({
        name: 'Meetup Arquitetura',
        capacity: 2,
        priceCents: 7500
      });

      const slowApprove = await createPurchase({
        eventId: evt.id,
        buyerEmail: 'a@exemplo.com',
        cardNumber: '4000000000000003',
        userId: 'usr_part_1',
        channel: 'web'
      });

      const slowDecline = await createPurchase({
        eventId: evt.id,
        buyerEmail: 'b@exemplo.com',
        cardNumber: '4000000000000004',
        userId: 'usr_part_1',
        channel: 'web'
      });

      // After fast window passes, slow cards must still be pending (occupying both seats)
      await sleep(Math.min(config.gatewayFastMaxMs + 80, config.gatewaySlowMinMs - 100));

      const stillApprove = await getTicketById(slowApprove.ticketId);
      const stillDecline = await getTicketById(slowDecline.ticketId);
      expect(stillApprove?.status).toBe('pending');
      expect(stillDecline?.status).toBe('pending');

      const midEvent = await getEventById(evt.id);
      expect(midEvent?.occupiedSeats).toBe(2);
      expect(midEvent?.availableSeats).toBe(0);

      // Wait for slow gateway to complete
      await Promise.all([
        waitForTicketStatus(
          slowApprove.ticketId,
          'confirmed',
          config.gatewaySlowMaxMs + 1500
        ),
        waitForTicketStatus(
          slowDecline.ticketId,
          'declined',
          config.gatewaySlowMaxMs + 1500
        )
      ]);

      // Only 0003 remains occupying 1 seat; 0004 released its seat
      const finalEvent = await getEventById(evt.id);
      expect(finalEvent?.occupiedSeats).toBe(1);
      expect(finalEvent?.availableSeats).toBe(1);
    });

    it('guarda WHERE status = pending do gateway não sobrescreve ingresso já marcado como cancelled', async () => {
      const evt = await createPublishedEvent({
        name: 'Evento Cancelamento Tardio',
        capacity: 5,
        priceCents: 10000
      });

      const slowTicket = await createPurchase({
        eventId: evt.id,
        buyerEmail: 'late@exemplo.com',
        cardNumber: '4000000000000003',
        userId: 'usr_part_1',
        channel: 'web'
      });

      expect((await getTicketById(slowTicket.ticketId))?.status).toBe('pending');

      // Simulate cancellation before slow gateway responds
      await pool.query(
        `UPDATE tickets SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
        [slowTicket.ticketId]
      );

      // Wait well past slow gateway completion
      await sleep(config.gatewaySlowMaxMs + 300);

      const afterLateCallback = await getTicketById(slowTicket.ticketId);
      expect(afterLateCallback?.status).toBe('cancelled');
    });
  });

  describe('C-F03-04: Ingressos esgotados na vitrine e concorrência R07 (30 simultâneas em lotação 5, 2 rodadas)', () => {
    it('vitrine exibe Ingressos esgotados quando sem vagas e recusa nova compra com 409', async () => {
      const evt = await createPublishedEvent({
        name: 'Show Íntimo Lotação 1',
        capacity: 1,
        priceCents: 15000
      });

      const part = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );

      const firstBuy = await part
        .post(`/events/${evt.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(firstBuy.status).toBe(302);

      // Storefront immediately shows "Ingressos esgotados" and hides buy button
      const storefront = await part.get('/');
      expect(storefront.status).toBe(200);
      expect(storefront.text).toContain('Ingressos esgotados');
      expect(storefront.text).not.toContain(`action="/events/${evt.id}/purchase"`);

      // Direct POST returns 409 with "Ingressos esgotados"
      const secondBuy = await part
        .post(`/events/${evt.id}/purchase`)
        .type('form')
        .send({ cardNumber: '4000000000000001' });
      expect(secondBuy.status).toBe(409);
      expect(secondBuy.text).toContain('Ingressos esgotados');

      const dbCount = await pool.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM tickets WHERE event_id = $1',
        [evt.id]
      );
      expect(dbCount.rows[0]?.total).toBe(1);
    });

    it('sob 30 chamadas simultâneas de createPurchase em evento de lotação 5 (2 rodadas), exatamente 5 têm sucesso e 25 falham com SoldOutError', async () => {
      for (let round = 1; round <= 2; round += 1) {
        const evt = await createPublishedEvent({
          name: `Evento Concorrência Rodada ${round}`,
          capacity: 5,
          priceCents: 10000
        });

        const calls = Array.from({ length: 30 }, (_, idx) =>
          createPurchase({
            eventId: evt.id,
            buyerEmail: `buyer-r${round}-${idx}@catraca.local`,
            cardNumber: '4000000000000001',
            userId: null,
            channel: 'partner'
          })
        );

        const settled = await Promise.allSettled(calls);
        const fulfilled = settled.filter(
          (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof createPurchase>>> =>
            r.status === 'fulfilled'
        );
        const rejected = settled.filter(
          (r): r is PromiseRejectedResult => r.status === 'rejected'
        );

        expect(fulfilled, `round ${round} fulfilled count`).toHaveLength(5);
        expect(rejected, `round ${round} rejected count`).toHaveLength(25);

        for (const failure of rejected) {
          expect(failure.reason).toBeInstanceOf(SoldOutError);
        }

        // Unique ticket IDs and codes
        const uniqueIds = new Set(fulfilled.map((r) => r.value.ticketId));
        const uniqueCodes = new Set(fulfilled.map((r) => r.value.code));
        expect(uniqueIds.size).toBe(5);
        expect(uniqueCodes.size).toBe(5);

        // Database integrity check
        const countRes = await pool.query<{ total: number }>(
          'SELECT COUNT(*)::int AS total FROM tickets WHERE event_id = $1',
          [evt.id]
        );
        expect(countRes.rows[0]?.total).toBe(5);

        const reloaded = await getEventById(evt.id);
        expect(reloaded?.occupiedSeats).toBe(5);
        expect(reloaded?.availableSeats).toBe(0);
      }
    });
  });

  describe('C-F03-05: Integração F02 -> F03 — lotação mínima e preço histórico (R03, R05, XF-03)', () => {
    it('rejeita redução de lotação abaixo de vagas ocupadas e preserva price_paid_cents histórico após alteração de preço', async () => {
      const evt = await createPublishedEvent({
        name: 'Workshop Preço Histórico',
        capacity: 2,
        priceCents: 10000 // R$ 100,00
      });

      // 1st purchase at R$ 100,00
      const firstTicket = await createPurchase({
        eventId: evt.id,
        buyerEmail: 'participante@catraca.local',
        cardNumber: '4000000000000001',
        userId: 'usr_part_1',
        channel: 'web'
      });
      expect(firstTicket.pricePaidCents).toBe(10000);

      // Increase capacity and change price to R$ 150,00 (allowed)
      const updated = await updateEvent(evt.id, 'usr_org_a', {
        name: evt.name,
        startsAt: evt.startsAt,
        location: evt.location,
        capacity: 3,
        priceCents: 15000 // R$ 150,00
      });
      expect(updated.capacity).toBe(3);
      expect(updated.priceCents).toBe(15000);
      expect(updated.occupiedSeats).toBe(1);
      expect(updated.availableSeats).toBe(2);

      // 2nd purchase at R$ 150,00
      const secondTicket = await createPurchase({
        eventId: evt.id,
        buyerEmail: 'participante@catraca.local',
        cardNumber: '4000000000000001',
        userId: 'usr_part_1',
        channel: 'web'
      });
      expect(secondTicket.pricePaidCents).toBe(15000);

      // Now 2 seats are occupied -> reducing capacity to 1 MUST be rejected (service + HTTP)
      await expect(
        updateEvent(evt.id, 'usr_org_a', {
          name: evt.name,
          startsAt: evt.startsAt,
          location: evt.location,
          capacity: 1,
          priceCents: 15000
        })
      ).rejects.toBeInstanceOf(ValidationError);

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const editRes = await orgA
        .post(`/organizer/events/${evt.id}/edit`)
        .type('form')
        .send({
          name: evt.name,
          startsAt: futureDateInput(20),
          location: evt.location,
          capacity: '1',
          price: '150,00'
        });
      expect(editRes.status).toBe(400);
      expect(editRes.text).toContain('vagas ocupadas (2)');

      // Reducing capacity down to exact occupied count (2) IS allowed
      const exactFit = await updateEvent(evt.id, 'usr_org_a', {
        name: evt.name,
        startsAt: evt.startsAt,
        location: evt.location,
        capacity: 2,
        priceCents: 20000
      });
      expect(exactFit.capacity).toBe(2);
      expect(exactFit.availableSeats).toBe(0);

      // Wait for confirmations and verify historical prices remain immutable (R03)
      await Promise.all([
        waitForTicketStatus(firstTicket.ticketId, 'confirmed'),
        waitForTicketStatus(secondTicket.ticketId, 'confirmed')
      ]);

      const storedFirst = await getTicketById(firstTicket.ticketId);
      const storedSecond = await getTicketById(secondTicket.ticketId);

      expect(storedFirst?.pricePaidCents).toBe(10000);
      expect(storedSecond?.pricePaidCents).toBe(15000);
    });
  });
});
