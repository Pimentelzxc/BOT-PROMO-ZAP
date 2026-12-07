import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { seal } from '../src/crypto.js';
import { collectStore } from '../src/discovery/service.js';
import { defaultStoreSettings, type StoreSettings } from '../src/discovery/domain.js';
const blank: Config = {
  port: 3001,
  origin: 'http://localhost:5173',
  publicBaseUrl: 'https://vorka.example',
  supabaseUrl: '',
  anonKey: '',
  adminEmails: [],
  encryptionKey: '',
  serviceRoleKey: '',
  trustProxy: false,
};
test('instalação sem credenciais informa pendência e impede gravações', async () => {
  const app = createApp(blank);
  const health = await request(app).get('/api/health').expect(200);
  assert.equal(health.body.configured, false);
  assert.equal(health.body.whatsapp, 'manual');
  const config = await request(app).get('/api/config').expect(200);
  assert.equal(config.body.configured, false);
  assert.ok(!('serviceRoleKey' in config.body));
  await request(app).post('/api/offers').send({ title: 'Tentativa' }).expect(503);
});
test('endpoints administrativos exigem Bearer e não aceitam segredo como chave pública', async () => {
  const anon = `e30.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.test`;
  const config = {
    ...blank,
    supabaseUrl: 'https://teste.supabase.co',
    anonKey: anon,
    adminEmails: ['admin@example.com'],
  };
  await request(createApp(config)).get('/api/dashboard').expect(401);
  await request(createApp(config)).get('/api/operations/status').expect(401);
  await request(createApp(config)).get('/api/whatsapp/manual').expect(401);
  await request(createApp(config)).post('/api/whatsapp/manual/authorize').send({ revision: 1, confirmed: true }).expect(401);
  await request(createApp(config)).post('/api/queue/22222222-2222-4222-8222-222222222222/publish').send({proof:'invalid',verified:true}).expect(401);
  await request(createApp(config))
    .post('/api/operations/authorize')
    .send({ confirmed_live: true })
    .expect(401);
  for (const path of [
    'monitors',
    'results',
    'history',
    'alerts',
    'settings',
    'usage',
    'logs',
    'status',
  ])
    await request(createApp(config))
      .get('/api/radar/' + path)
      .expect(401);
  const secret = { ...config, anonKey: 'sb_secret_NAO_EXPOR_TESTE' };
  const result = await request(createApp(secret)).get('/api/config').expect(503);
  assert.ok(!JSON.stringify(result.body).includes(secret.anonKey));
});
test('URLs de rastreio inválidas não alcançam o Supabase', async () => {
  await request(createApp(blank)).get('/r/invalid').expect(422);
});

test('CORS permite apenas as origens configuradas para o front local e Vercel', async () => {
  const app = createApp({ ...blank, origin: 'http://localhost:8082, https://vorka.vercel.app' });
  for (const origin of ['http://localhost:8082', 'https://vorka.vercel.app']) {
    const response = await request(app)
      .options('/api/dashboard')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization,content-type')
      .expect(204);
    assert.equal(response.headers['access-control-allow-origin'], origin);
    assert.match(response.headers['access-control-allow-headers'], /authorization/);
    assert.match(response.headers.vary, /Origin/);
  }
  const denied = await request(app)
    .options('/api/dashboard')
    .set('Origin', 'https://site-desconhecido.example')
    .set('Access-Control-Request-Method', 'GET')
    .expect(204);
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
});

const userId = '11111111-1111-4111-8111-111111111111';
const offerId = '33333333-3333-4333-8333-333333333333';
const queueId = '44444444-4444-4444-8444-444444444444';
const authenticatedConfig: Config = {
  ...blank,
  supabaseUrl: 'https://teste.supabase.co',
  anonKey: 'sb_publishable_CHAVE_PUBLICA_EXCLUSIVA_DE_TESTE',
  adminEmails: ['admin@example.com'],
  encryptionKey: 'a'.repeat(64),
};
test('V1 rejeita configuração com dois administradores', async () => {
  const result = await request(
    createApp({ ...authenticatedConfig, adminEmails: ['admin@example.com', 'outro@example.com'] }),
  )
    .get('/api/config')
    .expect(503);
  assert.match(result.body.error, /exatamente um administrador/);
});
test('V1 mantém acesso à emergência quando o limite comum é atingido, exigindo autenticação', async () => {
  const app = createApp(authenticatedConfig);
  for (let n = 0; n < 180; n++) await request(app).get('/api/health').expect(200);
  await request(app).get('/api/health').expect(429);
  await request(app).post('/api/operations/emergency-stop').send({}).expect(401);
});
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

test('API rejeita conta fora da lista mesmo com resposta Auth válida', async (t) => {
  // Respostas de serviço simuladas apenas neste teste; não são usadas pelo aplicativo.
  t.mock.method(globalThis, 'fetch', async () =>
    json({ id: userId, email: 'nao-autorizado@example.com' }),
  );
  await request(createApp(authenticatedConfig))
    .get('/api/dashboard')
    .set('Authorization', 'Bearer sessao-de-teste')
    .expect(403);
});

test('prévia assinada preserva a mensagem e rejeita confirmação adulterada', async (t) => {
  let recorded: Record<string, unknown> | undefined;
  const offer = {
    id: offerId,
    title: 'Produto de teste',
    affiliate_url: 'https://loja.example/afiliado',
    current_price: 99.9,
    original_price: null,
    coupon: '',
    description: '',
    image_url: null,
    tracking_token: offerId,
    updated_at: '2026-12-06T10:00:00+00:00',
  };
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) return json({ id: userId, email: 'admin@example.com' });
    if (url.includes('/rest/v1/offers?')) return json([offer]);
    if (
      url.includes('/rest/v1/message_templates?') ||
      url.includes('/rest/v1/automation_settings?')
    )
      return json([]);
    if (url.includes('/rest/v1/publication_queue?')) return json([{ offer_id: offerId }]);
    if (url.endsWith('/rpc/queue_action')) {
      recorded = JSON.parse(String(init?.body));
      return json(null);
    }
    throw new Error(`Endpoint de teste inesperado: ${url}`);
  });
  const app = createApp(authenticatedConfig);
  const preview = await request(app)
    .get(`/api/offers/${offerId}/message`)
    .set('Authorization', 'Bearer sessao-de-teste')
    .expect(200);
  assert.match(preview.body.message, /99,90/);
  assert.match(preview.body.message, /podemos receber uma comissão/);
  await request(app).post(`/api/queue/${queueId}/publish`).set('Authorization', 'Bearer sessao-de-teste')
    .send({ proof: 'adulterado', verified: true }).expect(422);
  await request(app).post(`/api/queue/${queueId}/publish`).set('Authorization', 'Bearer sessao-de-teste')
    .send({ proof: preview.body.proof, verified: true, number: 'outro-destino' }).expect(422);
  await request(app)
    .post(`/api/queue/${queueId}/action`)
    .set('Authorization', 'Bearer sessao-de-teste')
    .send({ action: 'confirm_manual', verified: true, proof: 'adulterado' })
    .expect(422);
  assert.equal(recorded, undefined);
  await request(app)
    .post(`/api/queue/${queueId}/action`)
    .set('Authorization', 'Bearer sessao-de-teste')
    .send({ action: 'confirm_manual', verified: true, proof: preview.body.proof })
    .expect(200);
  assert.equal(recorded?.p_message, preview.body.message);
  assert.equal(recorded?.p_expected_updated_at, offer.updated_at);
});

test('importador chama somente a API oficial e credenciais não retornam ao cliente', async (t) => {
  const token = 'TOKEN_PRIVADO_EXCLUSIVO_DE_TESTE';
  const encrypted = seal(token, authenticatedConfig.encryptionKey, `${userId}:mercado-livre`);
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) return json({ id: userId, email: 'admin@example.com' });
    if (url.includes('/rest/v1/affiliate_accounts?'))
      return json([
        {
          marketplace_slug: 'mercado-livre',
          identifier: 'teste',
          encrypted_credentials: encrypted,
        },
      ]);
    if (url === 'https://api.mercadolibre.com/items/MLB8642097530') {
      assert.equal((init?.headers as Record<string, string>).Authorization, `Bearer ${token}`);
      assert.equal(init?.redirect, 'error');
      return json({
        id: 'MLB8642097530',
        title: 'Produto autorizado de teste',
        status: 'active',
        currency_id: 'BRL',
        price: 99.9,
        permalink: 'https://produto.mercadolivre.com.br/MLB-8642097530-produto-_JM',
      });
    }
    throw new Error(`Endpoint de teste inesperado: ${url}`);
  });
  const app = createApp(authenticatedConfig);
  const accounts = await request(app)
    .get('/api/affiliates')
    .set('Authorization', 'Bearer sessao-de-teste')
    .expect(200);
  assert.equal(accounts.body[0].has_credentials, true);
  assert.ok(!JSON.stringify(accounts.body).includes(encrypted));
  assert.ok(!JSON.stringify(accounts.body).includes(token));
  const imported = await request(app)
    .post('/api/import')
    .set('Authorization', 'Bearer sessao-de-teste')
    .send({ url: 'https://produto.mercadolivre.com.br/MLB-8642097530-produto-_JM' })
    .expect(200);
  assert.equal(imported.body.current_price, 99.9);
  assert.equal(imported.body.original_price, null);
  assert.ok(!('rating' in imported.body));
  await request(app)
    .post('/api/import')
    .set('Authorization', 'Bearer sessao-de-teste')
    .send({ url: 'https://127.0.0.1/MLB-8642097530' })
    .expect(422);
});

test('importação da central não aceita origem automática fornecida pelo cliente', async (t) => {
  let recorded: any;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) return json({ id: userId, email: 'admin@example.com' });
    if (url.endsWith('/rpc/record_discoveries')) {
      recorded = JSON.parse(String(init?.body));
      return json([]);
    }
    throw new Error('Endpoint de teste inesperado.');
  });
  const payload = {
    store_slug: 'magalu',
    items: [
      {
        title: 'Produto exclusivo de teste',
        original_url: 'https://www.magazineluiza.com.br/produto-teste',
        current_price: 99.9,
        affiliate_url: 'https://www.magazinevoce.com.br/afiliado-teste',
        affiliate_verified: true,
      },
    ],
  };
  const app = createApp(authenticatedConfig);
  await request(app)
    .post('/api/discovery/import')
    .set('Authorization', 'Bearer sessao-de-teste')
    .send({ ...payload, source_kind: 'official_api' })
    .expect(422);
  assert.equal(recorded, undefined);
  await request(app)
    .post('/api/discovery/import')
    .set('Authorization', 'Bearer sessao-de-teste')
    .send(payload)
    .expect(201);
  assert.equal(recorded.p_source, 'manual');
  assert.equal(recorded.p_items[0].affiliate_verified, false);
});

test('a lista de lojas não devolve credenciais criptografadas ou tokens de concessão', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    if (String(input).endsWith('/auth/v1/user'))
      return json({ id: userId, email: 'admin@example.com' });
    if (String(input).includes('/rest/v1/store_settings?'))
      return json([
        {
          user_id: userId,
          store_slug: 'amazon',
          encrypted_credentials: 'CIPHERTEXT_EXCLUSIVO_DE_TESTE',
          run_token: 'TOKEN_DE_CONCESSAO_TESTE',
        },
        { user_id: userId, store_slug: 'pichau', collection_enabled: true },
      ]);
    throw new Error('Endpoint de teste inesperado.');
  });
  const result = await request(createApp(authenticatedConfig))
    .get('/api/discovery/stores')
    .set('Authorization', 'Bearer sessao-de-teste')
    .expect(200);
  const serialized = JSON.stringify(result.body);
  assert.deepEqual(result.body.map((row: any) => row.store_slug), [
    'mercado-livre', 'shopee', 'amazon', 'magalu', 'aliexpress',
  ]);
  assert.equal(result.body.every((row: any) => row.capabilities.scraping === false), true);
  assert.ok(!serialized.includes('CIPHERTEXT_EXCLUSIVO_DE_TESTE'));
  assert.ok(!serialized.includes('TOKEN_DE_CONCESSAO_TESTE'));
  assert.equal(result.body.find((row: any) => row.store_slug === 'amazon').has_credentials, true);
});

test('lojas retiradas não iniciam coleta mesmo com configuração antiga habilitada', async () => {
  const db = { rpc: () => { throw new Error('Nenhuma execução deve ser criada.'); } };
  for (const store_slug of ['pichau', 'kabum', 'terabyte'] as const) {
    const settings = {
      ...defaultStoreSettings, user_id: userId, store_slug,
      mode: 'scraping', collection_enabled: true, collection_authorized: true,
    } as StoreSettings;
    await assert.rejects(collectStore(db as any, settings, blank), /retirada das integrações ativas/);
  }
});
