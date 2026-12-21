import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed, SEED_USERS } from '../src/db/seed.js';
import {
  attachCurrentUser,
  requireParticipant,
  requirePartnerApiKey
} from '../src/modules/auth/middleware.js';
import {
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken
} from '../src/modules/auth/session.js';
import {
  formatBrl,
  formatDateTimePtBr,
  parseBrlToCents
} from '../src/shared/format.js';
import { escapeHtml } from '../src/shared/layout.js';
import {
  pool,
  resetAndSeedTestDb,
  resetTestDb,
  setupTestDb,
  teardownTestDb
} from './helpers/db.js';

describe('F01 — Plataforma, Banco de Dados, Auth e Controle de Acesso', () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await resetAndSeedTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  describe('C-F01-01: Saúde da aplicação', () => {
    it('GET /health retorna 200 com {"status":"ok"}', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });
  });

  describe('C-F01-02: Idempotência de migrations e seed', () => {
    it('executar migrations novamente não gera erro nem duplica registros em schema_migrations', async () => {
      const secondRun = await runMigrations(pool);
      expect(secondRun).toEqual([]);

      const result = await pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version ASC'
      );
      expect(result.rows.map((r) => r.version)).toContain('001_initial.sql');
      expect(
        result.rows.filter((r) => r.version === '001_initial.sql')
      ).toHaveLength(1);
    });

    it('executar seed repetidamente mantém exatamente os 3 usuários padrão sem duplicatas', async () => {
      await resetTestDb();
      await runSeed(pool);
      await runSeed(pool);
      await runSeed(pool);

      const result = await pool.query<{
        id: string;
        email: string;
        role: string;
      }>('SELECT id, email, role FROM users ORDER BY email ASC');

      expect(result.rows).toHaveLength(SEED_USERS.length);
      expect(result.rows).toEqual([
        { id: 'usr_org_a', email: 'org-a@catraca.local', role: 'organizer' },
        { id: 'usr_org_b', email: 'org-b@catraca.local', role: 'organizer' },
        {
          id: 'usr_part_1',
          email: 'participante@catraca.local',
          role: 'participant'
        }
      ]);
    });
  });

  describe('C-F01-03: Cadastro, login e logout de participante', () => {
    it('GET /signup não oferece opção de cadastro de organizador', async () => {
      const res = await request(app).get('/signup');
      expect(res.status).toBe(200);
      expect(res.text).toContain('Criar conta de participante');
      expect(res.text).not.toContain('name="role"');
      expect(res.text).not.toContain('value="organizer"');
    });

    it('participante cria conta (sempre role=participant), mantém sessão, faz logout e login novamente', async () => {
      const agent = request.agent(app);

      // Even if a malicious payload tries to pass role=organizer, it MUST be ignored
      const signupRes = await agent
        .post('/signup')
        .type('form')
        .send({
          name: 'Maria Silva',
          email: 'maria@exemplo.com',
          password: 'SenhaSegura123',
          role: 'organizer'
        });

      expect(signupRes.status).toBe(302);
      expect(signupRes.headers.location).toBe('/');
      const setCookieHeader = signupRes.headers['set-cookie'];
      expect(setCookieHeader).toBeDefined();
      expect(String(setCookieHeader)).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(String(setCookieHeader)).toContain('HttpOnly');

      const dbUser = await pool.query<{
        name: string;
        email: string;
        role: string;
      }>('SELECT name, email, role FROM users WHERE email = $1', [
        'maria@exemplo.com'
      ]);
      expect(dbUser.rows).toEqual([
        { name: 'Maria Silva', email: 'maria@exemplo.com', role: 'participant' }
      ]);

      // Home displays authenticated participant name and "Meus ingressos", not organizer link
      const homeWhileLoggedIn = await agent.get('/');
      expect(homeWhileLoggedIn.status).toBe(200);
      expect(homeWhileLoggedIn.text).toContain('Maria Silva');
      expect(homeWhileLoggedIn.text).toContain('Meus ingressos');
      expect(homeWhileLoggedIn.text).not.toContain('/organizer/events');

      // Logout clears session
      const logoutRes = await agent.post('/logout');
      expect(logoutRes.status).toBe(302);
      expect(logoutRes.headers.location).toBe('/');

      const homeAfterLogout = await agent.get('/');
      expect(homeAfterLogout.status).toBe(200);
      expect(homeAfterLogout.text).not.toContain('Maria Silva');
      expect(homeAfterLogout.text).toContain('Entrar');

      // Login again with created credentials
      const loginRes = await agent
        .post('/login')
        .type('form')
        .send({
          email: 'maria@exemplo.com',
          password: 'SenhaSegura123'
        });
      expect(loginRes.status).toBe(302);
      expect(loginRes.headers.location).toBe('/');

      const homeAfterLogin = await agent.get('/');
      expect(homeAfterLogin.status).toBe(200);
      expect(homeAfterLogin.text).toContain('Maria Silva');
    });

    it('rejeita cadastro com e-mail duplicado ou senha curta (< 6 chars)', async () => {
      const shortPasswordRes = await request(app)
        .post('/signup')
        .type('form')
        .send({
          name: 'João',
          email: 'joao@exemplo.com',
          password: '123'
        });
      expect(shortPasswordRes.status).toBe(400);
      expect(shortPasswordRes.text).toContain('6 caracteres');

      const duplicateEmailRes = await request(app)
        .post('/signup')
        .type('form')
        .send({
          name: 'Outro',
          email: 'participante@catraca.local',
          password: 'SenhaValida123'
        });
      expect(duplicateEmailRes.status).toBe(400);
      expect(duplicateEmailRes.text).toContain('já está cadastrado');
    });
  });

  describe('C-F01-04: Login de organizador da seed e integridade de sessão', () => {
    it('Organizador A autentica com credenciais da seed e redireciona para /organizer/events', async () => {
      const agent = request.agent(app);

      const loginRes = await agent
        .post('/login')
        .type('form')
        .send({
          email: 'org-a@catraca.local',
          password: 'OrganizadorA123!'
        });

      expect(loginRes.status).toBe(302);
      expect(loginRes.headers.location).toBe('/organizer/events');

      const eventsRes = await agent.get('/organizer/events');
      expect(eventsRes.status).toBe(200);
      expect(eventsRes.text).toContain('Organizador A');
      expect(eventsRes.text).toContain('Meus Eventos');
    });

    it('rejeita credenciais inválidas com 401 e rejeita cookie adulterado', async () => {
      const badLogin = await request(app)
        .post('/login')
        .type('form')
        .send({
          email: 'org-a@catraca.local',
          password: 'SenhaErrada'
        });
      expect(badLogin.status).toBe(401);
      expect(badLogin.text).toContain('E-mail ou senha inválidos');

      const validToken = signSessionToken({
        userId: 'usr_org_a',
        role: 'organizer'
      });
      const tamperedToken = `${validToken}tampered`;
      expect(verifySessionToken(tamperedToken)).toBeNull();

      const tamperedRes = await request(app)
        .get('/organizer/events')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${tamperedToken}`);
      expect(tamperedRes.status).toBe(302);
      expect(tamperedRes.headers.location).toBe('/login');
    });
  });

  describe('C-F01-05: Bloqueio de acesso por perfil (R13)', () => {
    it('visitante acessando /organizer/events recebe redirect 302 para /login', async () => {
      const res = await request(app).get('/organizer/events');
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('/login');
    });

    it('participante acessando /organizer/events recebe 403 sem dados de organizador', async () => {
      const agent = request.agent(app);
      await agent.post('/login').type('form').send({
        email: 'participante@catraca.local',
        password: 'Participante123!'
      });

      const res = await agent.get('/organizer/events');
      expect(res.status).toBe(403);
      expect(res.text).toContain('Acesso negado');
      expect(res.text).not.toContain('Área do Organizador');
      expect(res.text).not.toContain('Meus Eventos');
    });

    it('requireParticipant bloqueia visitante (302 /login) e organizador (403) e libera participante (200)', async () => {
      const testApp = express();
      testApp.use(cookieParser());
      testApp.use(attachCurrentUser);
      testApp.get('/participant-only', requireParticipant, (req, res) => {
        res.status(200).json({ userId: req.currentUser?.id });
      });

      const visitorRes = await request(testApp).get('/participant-only');
      expect(visitorRes.status).toBe(302);
      expect(visitorRes.headers.location).toBe('/login');

      const orgToken = signSessionToken({
        userId: 'usr_org_a',
        role: 'organizer'
      });
      const orgRes = await request(testApp)
        .get('/participant-only')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${orgToken}`);
      expect(orgRes.status).toBe(403);

      const partToken = signSessionToken({
        userId: 'usr_part_1',
        role: 'participant'
      });
      const partRes = await request(testApp)
        .get('/participant-only')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${partToken}`);
      expect(partRes.status).toBe(200);
      expect(partRes.body).toEqual({ userId: 'usr_part_1' });
    });
  });

  describe('C-F01-06: requireEventOwner bloqueia outro organizador sem vazar dados (R13)', () => {
    const secretEventId = 'evt_secret_org_a';
    const secretEventName = 'Show Ultra Secreto Organizador A';

    beforeEach(async () => {
      await pool.query(
        `INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status)
         VALUES ($1, $2, $3, NOW() + INTERVAL '10 days', $4, $5, $6, 'draft')`,
        [
          secretEventId,
          'usr_org_a',
          secretEventName,
          'Bar Secreto 99',
          50,
          7500
        ]
      );
    });

    it('permite acesso ao Organizador A (dono)', async () => {
      const agent = request.agent(app);
      await agent.post('/login').type('form').send({
        email: 'org-a@catraca.local',
        password: 'OrganizadorA123!'
      });

      const res = await agent.get(`/organizer/events/${secretEventId}`);
      expect(res.status).toBe(200);
      expect(res.text).toContain('Gestão do Evento');
    });

    it('bloqueia Organizador B com 403 e sem vazar nome ou dados do evento de A', async () => {
      const agent = request.agent(app);
      await agent.post('/login').type('form').send({
        email: 'org-b@catraca.local',
        password: 'OrganizadorB123!'
      });

      const res = await agent.get(`/organizer/events/${secretEventId}`);
      expect(res.status).toBe(403);
      expect(res.text).toContain('Evento não encontrado ou acesso negado');
      expect(res.text).not.toContain(secretEventName);
      expect(res.text).not.toContain('Bar Secreto 99');
    });

    it('bloqueia participante (403) e visitante (302 /login) sem vazar dados', async () => {
      const visitorRes = await request(app).get(
        `/organizer/events/${secretEventId}`
      );
      expect(visitorRes.status).toBe(302);
      expect(visitorRes.headers.location).toBe('/login');

      const partAgent = request.agent(app);
      await partAgent.post('/login').type('form').send({
        email: 'participante@catraca.local',
        password: 'Participante123!'
      });
      const partRes = await partAgent.get(`/organizer/events/${secretEventId}`);
      expect(partRes.status).toBe(403);
      expect(partRes.text).toContain('Evento não encontrado ou acesso negado');
      expect(partRes.text).not.toContain(secretEventName);
    });

    it('retorna 403 genérico para evento inexistente sem diferenciar de evento de outro organizador', async () => {
      const agent = request.agent(app);
      await agent.post('/login').type('form').send({
        email: 'org-a@catraca.local',
        password: 'OrganizadorA123!'
      });

      const res = await agent.get('/organizer/events/evt_inexistente');
      expect(res.status).toBe(403);
      expect(res.text).toContain('Evento não encontrado ou acesso negado');
    });
  });

  describe('C-F01-07: requirePartnerApiKey retorna 401 unauthorized', () => {
    it('rejeita requisição sem X-Api-Key e com chave inválida com 401 {"error":"unauthorized"}', async () => {
      const partnerTestApp = express();
      partnerTestApp.get('/api/partner/ping', requirePartnerApiKey, (_req, res) => {
        res.status(200).json({ ok: true });
      });

      const missingRes = await request(partnerTestApp).get('/api/partner/ping');
      expect(missingRes.status).toBe(401);
      expect(missingRes.body).toEqual({ error: 'unauthorized' });

      const invalidRes = await request(partnerTestApp)
        .get('/api/partner/ping')
        .set('X-Api-Key', 'chave-invalida');
      expect(invalidRes.status).toBe(401);
      expect(invalidRes.body).toEqual({ error: 'unauthorized' });

      const validRes = await request(partnerTestApp)
        .get('/api/partner/ping')
        .set('X-Api-Key', config.partnerApiKey);
      expect(validRes.status).toBe(200);
      expect(validRes.body).toEqual({ ok: true });
    });

    it('protege o namespace /api/partner na aplicação principal contra requisições sem chave ou chave inválida', async () => {
      const missingRes = await request(app).get('/api/partner/events');
      expect(missingRes.status).toBe(401);
      expect(missingRes.body).toEqual({ error: 'unauthorized' });

      const invalidRes = await request(app)
        .get('/api/partner/events')
        .set('X-Api-Key', 'wrong-key');
      expect(invalidRes.status).toBe(401);
      expect(invalidRes.body).toEqual({ error: 'unauthorized' });
    });
  });

  describe('Utilitários compartilhados (formatação BRL, data e XSS)', () => {
    it('formatBrl formata centavos no padrão pt-BR com espaço regular', () => {
      expect(formatBrl(0)).toBe('R$ 0,00');
      expect(formatBrl(10000)).toBe('R$ 100,00');
      expect(formatBrl(35000)).toBe('R$ 350,00');
      expect(formatBrl(123456)).toBe('R$ 1.234,56');
      expect(formatBrl(5)).toBe('R$ 0,05');
    });

    it('parseBrlToCents converte strings pt-BR e decimais para centavos', () => {
      expect(parseBrlToCents('100')).toBe(10000);
      expect(parseBrlToCents('100,50')).toBe(10050);
      expect(parseBrlToCents('1.250,75')).toBe(125075);
      expect(parseBrlToCents('R$ 350,00')).toBe(35000);
      expect(parseBrlToCents('49.90')).toBe(4990);
      expect(parseBrlToCents('')).toBeNull();
      expect(parseBrlToCents('abc')).toBeNull();
    });

    it('formatDateTimePtBr formata datas em America/Sao_Paulo', () => {
      // 2026-12-25T23:00:00Z = 25/12/2026 20:00 em America/Sao_Paulo (UTC-3)
      expect(formatDateTimePtBr('2026-12-25T23:00:00.000Z')).toBe(
        '25/12/2026 20:00'
      );
    });

    it('escapeHtml neutraliza tags e aspas contra XSS', () => {
      expect(escapeHtml('<script>alert("x")</script>')).toBe(
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
      );
    });
  });
});
