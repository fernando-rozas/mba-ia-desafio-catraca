import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  registerStorefrontPurchaseSlot,
  setManagementExtensions
} from '../src/modules/events/extensions.js';
import {
  createEvent,
  getEventById,
  listOrganizerEvents,
  listPublicEvents,
  parseEventDateInput,
  publishEvent,
  updateEvent
} from '../src/modules/events/service.js';
import { EventCancelledError, ValidationError } from '../src/shared/errors.js';
import { formatDateTimeInputValue } from '../src/shared/format.js';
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

function pastDateInput(daysAgo = 2): string {
  const date = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return formatDateTimeInputValue(date);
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

describe('F02 — Gestão de Eventos e Vitrine Pública', () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await resetAndSeedTestDb();
    registerStorefrontPurchaseSlot(null);
    setManagementExtensions({
      dashboard: null,
      checkin: null,
      cancellation: null
    });
  });

  afterAll(async () => {
    registerStorefrontPurchaseSlot(null);
    setManagementExtensions({
      dashboard: null,
      checkin: null,
      cancellation: null
    });
    await teardownTestDb();
  });

  describe('C-F02-01: Validações de criação e edição de eventos (R01)', () => {
    it('rejeita criação com data no passado, lotação <= 0, lotação decimal, preço <= 0 ou campos vazios sem inserir no banco', async () => {
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');

      const invalidPayloads = [
        {
          label: 'data no passado',
          body: {
            name: 'Show Passado',
            startsAt: pastDateInput(1),
            location: 'Bar Central',
            capacity: '50',
            price: '80,00'
          },
          expectedError: 'futuro'
        },
        {
          label: 'lotação 0',
          body: {
            name: 'Show Sem Vagas',
            startsAt: futureDateInput(10),
            location: 'Bar Central',
            capacity: '0',
            price: '80,00'
          },
          expectedError: 'maior ou igual a 1'
        },
        {
          label: 'lotação decimal',
          body: {
            name: 'Show Decimal',
            startsAt: futureDateInput(10),
            location: 'Bar Central',
            capacity: '10.5',
            price: '80,00'
          },
          expectedError: 'inteiro'
        },
        {
          label: 'preço 0',
          body: {
            name: 'Show Grátis',
            startsAt: futureDateInput(10),
            location: 'Bar Central',
            capacity: '20',
            price: '0'
          },
          expectedError: 'maior que R$ 0,00'
        },
        {
          label: 'preço negativo',
          body: {
            name: 'Show Negativo',
            startsAt: futureDateInput(10),
            location: 'Bar Central',
            capacity: '20',
            price: '-15,00'
          },
          expectedError: 'maior que R$ 0,00'
        },
        {
          label: 'nome vazio',
          body: {
            name: '   ',
            startsAt: futureDateInput(10),
            location: 'Bar Central',
            capacity: '20',
            price: '50,00'
          },
          expectedError: 'nome do evento'
        },
        {
          label: 'local vazio',
          body: {
            name: 'Show Sem Local',
            startsAt: futureDateInput(10),
            location: '',
            capacity: '20',
            price: '50,00'
          },
          expectedError: 'local do evento'
        }
      ];

      for (const testCase of invalidPayloads) {
        const res = await orgA
          .post('/organizer/events')
          .type('form')
          .send(testCase.body);

        expect(res.status, testCase.label).toBe(400);
        expect(res.text, testCase.label).toContain(testCase.expectedError);
      }

      const countRes = await pool.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM events'
      );
      expect(countRes.rows[0]?.total).toBe(0);
    });

    it('aceita criação válida com preços em formatos 100, 100.00 e 100,50 e gera ID evt_<8 hex>', async () => {
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');

      const res1 = await orgA
        .post('/organizer/events')
        .type('form')
        .send({
          name: 'Show Acústico',
          startsAt: futureDateInput(12, 21, 30),
          location: 'Bar da Esquina',
          capacity: '40',
          price: '100'
        });
      expect(res1.status).toBe(302);
      expect(res1.headers.location).toMatch(/^\/organizer\/events\/evt_[0-9a-f]{8}\?created=1$/);

      const res2 = await orgA
        .post('/organizer/events')
        .type('form')
        .send({
          name: 'Workshop TypeScript',
          startsAt: futureDateInput(14, 19, 0),
          location: 'Coworking Centro',
          capacity: '25',
          price: '100.00'
        });
      expect(res2.status).toBe(302);

      const res3 = await orgA
        .post('/organizer/events')
        .type('form')
        .send({
          name: 'Meetup IA',
          startsAt: futureDateInput(16, 18, 30),
          location: 'Auditório Sul',
          capacity: '60',
          price: '125,50'
        });
      expect(res3.status).toBe(302);

      const events = await listOrganizerEvents('usr_org_a');
      expect(events).toHaveLength(3);
      expect(events.map((e) => e.priceCents).sort((a, b) => a - b)).toEqual([
        10000,
        10000,
        12550
      ]);
      for (const evt of events) {
        expect(evt.id).toMatch(/^evt_[0-9a-f]{8}$/);
        expect(evt.status).toBe('draft');
      }
    });

    it('rejeita edição com data no passado, lotação 0 ou preço 0 preservando dados anteriores', async () => {
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const created = await createEvent('usr_org_a', {
        name: 'Evento Original',
        startsAt: futureDateInput(20),
        location: 'Local Original',
        capacity: 50,
        priceCents: 9000
      });

      const pastRes = await orgA
        .post(`/organizer/events/${created.id}/edit`)
        .type('form')
        .send({
          name: 'Evento Alterado',
          startsAt: pastDateInput(3),
          location: 'Novo Local',
          capacity: '50',
          price: '90,00'
        });
      expect(pastRes.status).toBe(400);
      expect(pastRes.text).toContain('futuro');

      const zeroPriceRes = await orgA
        .post(`/organizer/events/${created.id}/edit`)
        .type('form')
        .send({
          name: 'Evento Alterado',
          startsAt: futureDateInput(25),
          location: 'Novo Local',
          capacity: '50',
          price: '0,00'
        });
      expect(zeroPriceRes.status).toBe(400);
      expect(zeroPriceRes.text).toContain('maior que R$ 0,00');

      const reloaded = await getEventById(created.id);
      expect(reloaded?.name).toBe('Evento Original');
      expect(reloaded?.location).toBe('Local Original');
      expect(reloaded?.priceCents).toBe(9000);
    });

    it('parseEventDateInput interpreta datetime-local em America/Sao_Paulo sem deslocar horário em round-trip', () => {
      const parsed = parseEventDateInput('2028-07-20T20:30');
      expect(parsed).not.toBeNull();
      expect(parsed?.toISOString()).toBe('2028-07-20T23:30:00.000Z');
      expect(formatDateTimeInputValue(parsed!)).toBe('2028-07-20T20:30');
      expect(parseEventDateInput('2028-02-30T10:00')).toBeNull();
    });
  });

  describe('C-F02-02: Ciclo de vida draft -> published e vitrine pública (R02, R05, R07)', () => {
    it('evento nasce como rascunho oculto da vitrine e aparece após publicação ordenado por starts_at ASC', async () => {
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');

      const createRes = await orgA
        .post('/organizer/events')
        .type('form')
        .send({
          name: 'Noite de Jazz no Bar',
          startsAt: futureDateInput(20, 21, 0),
          location: 'Jazz Club SP',
          capacity: '30',
          price: '75,50'
        });
      expect(createRes.status).toBe(302);
      const locationHeader = createRes.headers.location ?? '';
      const eventId = locationHeader
        .replace('/organizer/events/', '')
        .split('?')[0]!;

      // Draft MUST NOT appear on public storefront
      const storefrontBefore = await request(app).get('/');
      expect(storefrontBefore.status).toBe(200);
      expect(storefrontBefore.text).not.toContain('Noite de Jazz no Bar');
      expect(storefrontBefore.text).toContain('Nenhum evento publicado no momento');

      // Management page displays Rascunho and Publish button
      const mgmtDraft = await orgA.get(`/organizer/events/${eventId}`);
      expect(mgmtDraft.status).toBe(200);
      expect(mgmtDraft.text).toContain('Rascunho');
      expect(mgmtDraft.text).toContain('Publicar evento');
      expect(mgmtDraft.text).toContain(eventId);

      // Publish event
      const publishRes = await orgA.post(`/organizer/events/${eventId}/publish`);
      expect(publishRes.status).toBe(302);
      expect(publishRes.headers.location).toBe(
        `/organizer/events/${eventId}?published=1`
      );

      // Management page now displays Publicado and hides Publish button
      const mgmtPublished = await orgA.get(`/organizer/events/${eventId}`);
      expect(mgmtPublished.status).toBe(200);
      expect(mgmtPublished.text).toContain('Publicado');
      expect(mgmtPublished.text).not.toContain('Publicar evento');

      // Public storefront now shows the published event with BRL price and available seats
      const storefrontAfter = await request(app).get('/');
      expect(storefrontAfter.status).toBe(200);
      expect(storefrontAfter.text).toContain('Noite de Jazz no Bar');
      expect(storefrontAfter.text).toContain('Jazz Club SP');
      expect(storefrontAfter.text).toContain('R$ 75,50');
      expect(storefrontAfter.text).toContain('30');

      // Create an earlier published event to verify starts_at ASC ordering
      const earlierEvent = await createEvent('usr_org_a', {
        name: 'Evento Mais Próximo',
        startsAt: futureDateInput(5, 19, 0),
        location: 'Espaço A',
        capacity: 15,
        priceCents: 4000
      });
      await publishEvent(earlierEvent.id, 'usr_org_a');

      const publicEvents = await listPublicEvents();
      expect(publicEvents.map((e) => e.name)).toEqual([
        'Evento Mais Próximo',
        'Noite de Jazz no Bar'
      ]);

      const storefrontOrdered = await request(app).get('/');
      expect(
        storefrontOrdered.text.indexOf('Evento Mais Próximo')
      ).toBeLessThan(storefrontOrdered.text.indexOf('Noite de Jazz no Bar'));
    });

    it('exibe "Ingressos esgotados" na vitrine quando availableSeats === 0 (R07) e oculta eventos cancelados (R02/R05)', async () => {
      const soldOutEvent = await createEvent('usr_org_a', {
        name: 'Show Lotado',
        startsAt: futureDateInput(8),
        location: 'Bar Pequeno',
        capacity: 2,
        priceCents: 5000
      });
      await publishEvent(soldOutEvent.id, 'usr_org_a');

      await pool.query(
        `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in, channel)
         VALUES
           ('tkt_so_1', $1, 'usr_part_1', 'participante@catraca.local', 'SOLD0001', 'confirmed', 5000, false, 'web'),
           ('tkt_so_2', $1, 'usr_part_1', 'participante@catraca.local', 'SOLD0002', 'pending', 5000, false, 'web')`,
        [soldOutEvent.id]
      );

      const cancelledEvent = await createEvent('usr_org_a', {
        name: 'Show Cancelado',
        startsAt: futureDateInput(9),
        location: 'Bar Fechado',
        capacity: 20,
        priceCents: 6000
      });
      await pool.query(
        `UPDATE events SET status = 'cancelled' WHERE id = $1`,
        [cancelledEvent.id]
      );

      const loadedCancelled = await getEventById(cancelledEvent.id);
      expect(loadedCancelled?.availableSeats).toBe(0);

      const storefront = await request(app).get('/');
      expect(storefront.status).toBe(200);
      expect(storefront.text).toContain('Show Lotado');
      expect(storefront.text).toContain('Ingressos esgotados');
      expect(storefront.text).not.toContain('Show Cancelado');
    });

    it('bloqueia edição e republicação de evento cancelado (R11) e republicação de evento já publicado', async () => {
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');

      const evt = await createEvent('usr_org_a', {
        name: 'Evento para Cancelar',
        startsAt: futureDateInput(12),
        location: 'Galpão 1',
        capacity: 10,
        priceCents: 5000
      });
      await publishEvent(evt.id, 'usr_org_a');

      // Re-publishing an already published event returns 409
      const republishRes = await orgA.post(`/organizer/events/${evt.id}/publish`);
      expect(republishRes.status).toBe(409);

      // Simulate cancelled state
      await pool.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [
        evt.id
      ]);

      await expect(
        updateEvent(evt.id, 'usr_org_a', {
          name: 'Tentativa Edição',
          startsAt: futureDateInput(15),
          location: 'Outro',
          capacity: 20,
          priceCents: 8000
        })
      ).rejects.toBeInstanceOf(EventCancelledError);

      await expect(
        publishEvent(evt.id, 'usr_org_a')
      ).rejects.toBeInstanceOf(EventCancelledError);

      const mgmtCancelled = await orgA.get(`/organizer/events/${evt.id}`);
      expect(mgmtCancelled.status).toBe(200);
      expect(mgmtCancelled.text).toContain('Cancelado');
      expect(mgmtCancelled.text).not.toContain('Salvar alterações');
      expect(mgmtCancelled.text).not.toContain('Publicar evento');

      const editCancelledRes = await orgA
        .post(`/organizer/events/${evt.id}/edit`)
        .type('form')
        .send({
          name: 'Tentativa HTTP',
          startsAt: futureDateInput(15),
          location: 'Outro',
          capacity: '20',
          price: '80,00'
        });
      expect(editCancelledRes.status).toBe(409);

      const publishCancelledRes = await orgA.post(
        `/organizer/events/${evt.id}/publish`
      );
      expect(publishCancelledRes.status).toBe(409);
    });
  });

  describe('C-F02-03: Edição de lotação e preço respeitando vagas ocupadas (R03, R05)', () => {
    it('rejeita redução abaixo de occupiedSeats (pending+confirmed), ignora declined/cancelled/refunded, aceita aumento e preserva price_paid_cents', async () => {
      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const evt = await createEvent('usr_org_a', {
        name: 'Festival Indie',
        startsAt: futureDateInput(15, 20, 0),
        location: 'Casa de Shows',
        capacity: 10,
        priceCents: 10000
      });
      await publishEvent(evt.id, 'usr_org_a');

      // Insert 3 occupied tickets (2 confirmed + 1 pending) and 2 non-occupying tickets (1 declined + 1 refunded)
      await pool.query(
        `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in, channel)
         VALUES
           ('tkt_1', $1, 'usr_part_1', 'participante@catraca.local', 'CODE0001', 'confirmed', 10000, false, 'web'),
           ('tkt_2', $1, 'usr_part_1', 'participante@catraca.local', 'CODE0002', 'confirmed', 10000, false, 'partner'),
           ('tkt_3', $1, 'usr_part_1', 'participante@catraca.local', 'CODE0003', 'pending', 10000, false, 'web'),
           ('tkt_4', $1, 'usr_part_1', 'participante@catraca.local', 'CODE0004', 'declined', 10000, false, 'web'),
           ('tkt_5', $1, 'usr_part_1', 'participante@catraca.local', 'CODE0005', 'refunded', 10000, false, 'web')`,
        [evt.id]
      );

      const beforeEdit = await getEventById(evt.id);
      expect(beforeEdit?.occupiedSeats).toBe(3);
      expect(beforeEdit?.availableSeats).toBe(7);

      // Trying to reduce capacity to 2 (< 3 occupied) MUST fail with 400
      const reduceBelowRes = await orgA
        .post(`/organizer/events/${evt.id}/edit`)
        .type('form')
        .send({
          name: 'Festival Indie',
          startsAt: futureDateInput(18, 20, 0),
          location: 'Casa de Shows',
          capacity: '2',
          price: '100,00'
        });
      expect(reduceBelowRes.status).toBe(400);
      expect(reduceBelowRes.text).toContain(
        'A lotação não pode ser menor que as vagas ocupadas'
      );

      // Direct service validation check
      await expect(
        updateEvent(evt.id, 'usr_org_a', {
          name: 'Festival Indie',
          startsAt: futureDateInput(18, 20, 0),
          location: 'Casa de Shows',
          capacity: 2,
          priceCents: 10000
        })
      ).rejects.toBeInstanceOf(ValidationError);

      // Reducing capacity to exactly occupiedSeats (3) IS allowed -> availableSeats = 0
      const reduceExactRes = await orgA
        .post(`/organizer/events/${evt.id}/edit`)
        .type('form')
        .send({
          name: 'Festival Indie',
          startsAt: futureDateInput(18, 20, 0),
          location: 'Casa de Shows',
          capacity: '3',
          price: '100,00'
        });
      expect(reduceExactRes.status).toBe(302);

      const afterExact = await getEventById(evt.id);
      expect(afterExact?.capacity).toBe(3);
      expect(afterExact?.occupiedSeats).toBe(3);
      expect(afterExact?.availableSeats).toBe(0);

      // Increasing capacity to 25 and changing price from R$ 100,00 to R$ 150,00
      const increaseAndRepriceRes = await orgA
        .post(`/organizer/events/${evt.id}/edit`)
        .type('form')
        .send({
          name: 'Festival Indie — 2º Lote',
          startsAt: futureDateInput(20, 21, 0),
          location: 'Arena Maior',
          capacity: '25',
          price: '150,00'
        });
      expect(increaseAndRepriceRes.status).toBe(302);
      expect(increaseAndRepriceRes.headers.location).toBe(
        `/organizer/events/${evt.id}?updated=1`
      );

      const afterIncrease = await getEventById(evt.id);
      expect(afterIncrease?.name).toBe('Festival Indie — 2º Lote');
      expect(afterIncrease?.location).toBe('Arena Maior');
      expect(afterIncrease?.capacity).toBe(25);
      expect(afterIncrease?.occupiedSeats).toBe(3);
      expect(afterIncrease?.availableSeats).toBe(22);
      expect(afterIncrease?.priceCents).toBe(15000);

      // Existing tickets MUST keep original price_paid_cents = 10000 (R03)
      const ticketsRes = await pool.query<{
        id: string;
        price_paid_cents: number;
      }>('SELECT id, price_paid_cents FROM tickets WHERE event_id = $1 ORDER BY id', [
        evt.id
      ]);
      expect(ticketsRes.rows).toHaveLength(5);
      for (const ticket of ticketsRes.rows) {
        expect(ticket.price_paid_cents).toBe(10000);
      }
    });
  });

  describe('C-F02-04: URL dedicada e isolamento entre organizadores (R04, R13, XF-01)', () => {
    it('Organizador A vê e edita seu evento; Organizador B não vê nem acessa/edita/publica evento de A', async () => {
      const evtA = await createEvent('usr_org_a', {
        name: 'Evento Privado Org A',
        startsAt: futureDateInput(10),
        location: 'Sala Privada A',
        capacity: 30,
        priceCents: 8000
      });
      const evtB = await createEvent('usr_org_b', {
        name: 'Evento Exclusivo Org B',
        startsAt: futureDateInput(11),
        location: 'Sala Exclusiva B',
        capacity: 40,
        priceCents: 9000
      });

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const orgB = await loginAs(app, 'org-b@catraca.local', 'OrganizadorB123!');

      // List isolation
      const listA = await orgA.get('/organizer/events');
      expect(listA.status).toBe(200);
      expect(listA.text).toContain('Evento Privado Org A');
      expect(listA.text).toContain(`/organizer/events/${evtA.id}`);
      expect(listA.text).not.toContain('Evento Exclusivo Org B');

      const listB = await orgB.get('/organizer/events');
      expect(listB.status).toBe(200);
      expect(listB.text).toContain('Evento Exclusivo Org B');
      expect(listB.text).not.toContain('Evento Privado Org A');

      // Direct management URL access by owner A succeeds
      const mgmtA = await orgA.get(`/organizer/events/${evtA.id}`);
      expect(mgmtA.status).toBe(200);
      expect(mgmtA.text).toContain('Gestão do Evento');
      expect(mgmtA.text).toContain('Evento Privado Org A');
      expect(mgmtA.text).toContain('Sala Privada A');

      // Org B cannot GET, edit, or publish Org A's event (403 without leaking any event data)
      const bGetA = await orgB.get(`/organizer/events/${evtA.id}`);
      expect(bGetA.status).toBe(403);
      expect(bGetA.text).toContain('Evento não encontrado ou acesso negado');
      expect(bGetA.text).not.toContain('Evento Privado Org A');
      expect(bGetA.text).not.toContain('Sala Privada A');

      const bEditA = await orgB
        .post(`/organizer/events/${evtA.id}/edit`)
        .type('form')
        .send({
          name: 'Hackeado por B',
          startsAt: futureDateInput(20),
          location: 'Local B',
          capacity: '50',
          price: '10,00'
        });
      expect(bEditA.status).toBe(403);
      expect(bEditA.text).not.toContain('Evento Privado Org A');

      const bPublishA = await orgB.post(`/organizer/events/${evtA.id}/publish`);
      expect(bPublishA.status).toBe(403);
      expect(bPublishA.text).not.toContain('Evento Privado Org A');

      // Verify Org A's event remained completely untouched
      const unchangedA = await getEventById(evtA.id);
      expect(unchangedA?.name).toBe('Evento Privado Org A');
      expect(unchangedA?.status).toBe('draft');
      expect(evtB.organizerId).toBe('usr_org_b');
    });

    it('bloqueia participante (403) e visitante (302 /login) em todas as rotas de gestão de eventos', async () => {
      const evtA = await createEvent('usr_org_a', {
        name: 'Evento Protegido',
        startsAt: futureDateInput(10),
        location: 'Bar Protegido',
        capacity: 20,
        priceCents: 6500
      });

      const part = await loginAs(
        app,
        'participante@catraca.local',
        'Participante123!'
      );

      // Visitor redirects to /login on all organizer routes
      const visitorGets = [
        '/organizer/events',
        '/organizer/events/new',
        `/organizer/events/${evtA.id}`
      ];
      for (const path of visitorGets) {
        const res = await request(app).get(path);
        expect(res.status, `visitor GET ${path}`).toBe(302);
        expect(res.headers.location, `visitor GET ${path}`).toBe('/login');
      }

      const visitorPosts = [
        '/organizer/events',
        `/organizer/events/${evtA.id}/edit`,
        `/organizer/events/${evtA.id}/publish`
      ];
      for (const path of visitorPosts) {
        const res = await request(app).post(path).type('form').send({});
        expect(res.status, `visitor POST ${path}`).toBe(302);
        expect(res.headers.location, `visitor POST ${path}`).toBe('/login');
      }

      // Participant gets 403 on all organizer routes without leaking event info
      for (const path of visitorGets) {
        const res = await part.get(path);
        expect(res.status, `participant GET ${path}`).toBe(403);
        expect(res.text).not.toContain('Evento Protegido');
        expect(res.text).not.toContain('Bar Protegido');
      }

      for (const path of visitorPosts) {
        const res = await part.post(path).type('form').send({});
        expect(res.status, `participant POST ${path}`).toBe(403);
        expect(res.text).not.toContain('Evento Protegido');
      }
    });
  });

  describe('Slots de extensão (F03 / F05 / F06) e proteção contra XSS', () => {
    it('permite plugar slots de vitrine e de gestão sem modificar rotas da F02 e escapa HTML', async () => {
      const xssEvent = await createEvent('usr_org_a', {
        name: 'Show <script>alert("xss")</script>',
        startsAt: futureDateInput(10),
        location: 'Bar <b>"Teste"</b>',
        capacity: 10,
        priceCents: 5000
      });
      await publishEvent(xssEvent.id, 'usr_org_a');

      registerStorefrontPurchaseSlot(
        ({ event }) => `<div data-testid="purchase-slot">Comprar ${event.id}</div>`
      );
      setManagementExtensions({
        dashboard: () => '<section data-testid="dashboard-slot">Painel F05</section>',
        checkin: () => '<section data-testid="checkin-slot">Check-in F05</section>',
        cancellation: () =>
          '<section data-testid="cancellation-slot">Cancelamento F06</section>'
      });

      const storefront = await request(app).get('/');
      expect(storefront.status).toBe(200);
      expect(storefront.text).toContain(
        'Show &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
      );
      expect(storefront.text).not.toContain('<script>alert("xss")</script>');
      expect(storefront.text).toContain(`Comprar ${xssEvent.id}`);

      const orgA = await loginAs(app, 'org-a@catraca.local', 'OrganizadorA123!');
      const mgmt = await orgA.get(`/organizer/events/${xssEvent.id}`);
      expect(mgmt.status).toBe(200);
      expect(mgmt.text).not.toContain('<script>alert("xss")</script>');
      expect(mgmt.text).toContain('Painel F05');
      expect(mgmt.text).toContain('Check-in F05');
      expect(mgmt.text).toContain('Cancelamento F06');
    });
  });
});
