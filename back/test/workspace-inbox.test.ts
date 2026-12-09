import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { inboxMessageLinks, inboxProductLink } from '../src/offer-inbox.js';
import { dayOffset, destinationAllows, scheduleStatus, updateWorkspace } from '../src/workspace-state.js';
import { shopeeConversions } from '../src/shopee-conversions.js';

const owner = '11111111-1111-4111-8111-111111111111';
const group = '123456789@g.us';
const other = '987654321@g.us';
const amazon = 'https://www.amazon.com.br/dp/B012345678';
const forwarded = `${amazon}?tag=anterior-20`;
function record(remoteJid: string, fromMe: boolean, text: string) {
  return { key: { remoteJid, fromMe }, messageTimestamp: 1785401280, message: { extendedTextMessage: { text } } };
}

test('a caixa de entrada só usa os links do próprio administrador no grupo dedicado', () => {
  const items = inboxMessageLinks([
    record(other, true, 'https://shopee.com.br/product/22/33'),
    record(group, false, 'https://shopee.com.br/product/44/55'),
    record(group, true, `Título e preço que não entram no rascunho (${forwarded}). https://example.com/ignorado`),
    record(group, true, `${amazon}?tag=outro-20`),
  ], group);
  assert.deepEqual(items.map(({ url, store }) => ({ url, store })), [{ url: amazon, store: 'amazon' }]);
});

test('links são normalizados e encurtadores nunca podem trocar de loja ou alcançar hosts privados', async () => {
  assert.deepEqual(await inboxProductLink(forwarded), { market: 'amazon', url: amazon });
  assert.equal((await inboxProductLink('https://shopee.com.br/cadeira-i.44.55')).url, 'https://shopee.com.br/product/44/55');
  assert.equal((await inboxProductLink('https://amzn.to/curto', async () => forwarded)).url, amazon);
  await assert.rejects(inboxProductLink('https://amzn.to/curto', async () => 'https://127.0.0.1/sensivel'));
  await assert.rejects(inboxProductLink('https://amzn.to/curto', async () => 'https://shopee.com.br/product/44/55'));
  await assert.rejects(inboxProductLink('https://meli.la/curto', async () => 'https://www.mercadolivre.com.br/social/ofertas'));
});

test('janela de São Paulo respeita dias e limites do horário', () => {
  assert.equal(dayOffset('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(scheduleStatus([1], 8, 22, new Date('2026-12-07T10:59:59Z')), { open: false, next: '2026-12-07T11:00:00.000Z' });
  assert.deepEqual(scheduleStatus([1], 8, 22, new Date('2026-12-07T11:00:00Z')), { open: true, next: null });
  assert.deepEqual(scheduleStatus([1], 8, 22, new Date('2026-12-08T01:00:00Z')), { open: false, next: '2026-12-14T11:00:00.000Z' });
});

test('relatório Shopee mantém valores estimados de pedidos concluídos e respeita o intervalo', async (t) => {
  const purchaseTime = Date.parse('2026-12-07T12:00:00-03:00') / 1000;
  const items = [{ itemName: 'Controle', itemPrice: '189.90', qty: 2, itemTotalCommission: '13.37' }];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    assert.equal(url, 'https://open-api.affiliate.shopee.com.br/graphql');
    assert.match(String(init?.body), /conversionReport/);
    return Response.json({ data: { conversionReport: { nodes: [{ purchaseTime, orders: [
      { orderId: '123', orderStatus: 'COMPLETED', items }, { orderId: '456', orderStatus: 'CANCELLED', items },
    ] }], pageInfo: { hasNextPage: false } } } });
  });
  const rows = await shopeeConversions({ app_id: '123', app_secret: 'fixture' }, '2026-12-07', '2026-12-07');
  assert.deepEqual(rows, [{ store: 'shopee', reference: '123', date: '2026-12-07', product: 'Controle', gross: 379.8, commission: 13.37, source: 'shopee_estimated' }]);
});

test('API protege grupo e métricas, cria uma vez e prepara rascunho Amazon apenas com o ID', async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), 'vorka-workspace-'));
  t.after(() => rm(stateDirectory, { recursive: true, force: true }));
  const config: Config = {
    port: 3001, origin: 'http://localhost:5173', publicBaseUrl: 'https://vorka.example', supabaseUrl: 'https://mockproject.supabase.co',
    anonKey: 'sb_publishable_fixture', adminEmails: ['admin@example.com'], serviceRoleKey: 'fixture',
    encryptionKey: 'bc'.repeat(32), trustProxy: false, operations: { stateDirectory },
    discovery: { workerEnabled: false, feedHosts: [], evolutionUrl: 'https://evolution.example', evolutionKey: 'fixture-key', evolutionInstance: 'vorka-promo',
      channelJid: '123456@newsletter', channelVerified: true, mediaVerified: false },
  };
  let createCount = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname;
    if (path === '/auth/v1/user') return Response.json({ id: owner, email: 'admin@example.com' });
    if (path === '/rest/v1/store_settings') return Response.json([]);
    if (path === '/rest/v1/affiliate_accounts') return Response.json({ identifier: 'contavorka-20' });
    if (path === '/rest/v1/publication_history') {
      assert.equal(url.searchParams.get('user_id'), `eq.${owner}`);
      return Response.json([{ published_at: '2026-12-08T12:00:00Z', offers: { id: owner, marketplace_slug: 'amazon', title: 'Produto publicado', affiliate_url: amazon, image_url: 'https://example.com/img.png' } }]);
    }
    if (path === '/instance/fetchInstances') return Response.json([{ name: 'vorka-promo', connectionStatus: 'open', ownerJid: '5511999999999@s.whatsapp.net' }]);
    if (path === '/group/fetchAllGroups/vorka-promo') return Response.json([]);
    if (path === '/group/create/vorka-promo') {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.participants, ['5511999999999']);
      createCount++;
      return Response.json({ id: group });
    }
    if (path === '/chat/findMessages/vorka-promo') {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.where.key, { remoteJid: group, fromMe: true });
      return Response.json({ messages: { records: [record(group, true, forwarded), record(other, true, 'https://shopee.com.br/product/44/55')] } });
    }
    throw new Error(`Unexpected provider route ${path}`);
  });
  const app = request(createApp(config));
  const bearer = { Authorization: 'Bearer fixture' };
  await app.get('/api/offer-inbox/messages').expect(401);
  await app.get('/api/workspace/metrics').expect(401);
  await app.post('/api/offer-inbox/group').set(bearer).expect(201);
  await app.post('/api/offer-inbox/group').set(bearer).expect(200);
  assert.equal(createCount, 1);
  const messages = await app.get('/api/offer-inbox/messages').set(bearer).expect(200);
  assert.equal(messages.body.items.length, 1);
  const prepared = await app.post('/api/offer-inbox/prepare').set(bearer).send({ url: forwarded }).expect(200);
  assert.equal(prepared.body.affiliate_url, `${amazon}?tag=contavorka-20`);
  assert.equal(prepared.body.current_price, null);
  assert.equal(prepared.body.title, '');
  await app.get('/api/storefront/vorkapromo').expect(404);
  await app.put('/api/workspace').set(bearer).send({ site: { enabled: true, slug: 'vorkapromo', description: 'Vitrine', cover_url: '', channel_url: '', show_images: false } }).expect(200);
  const storefront = await app.get('/api/storefront/vorkapromo').expect(200);
  assert.equal(storefront.body.offers[0].title, 'Produto publicado');
  assert.ok(!('image_url' in storefront.body.offers[0]));
  assert.ok(!('owner' in storefront.body));
  await updateWorkspace(config, owner, (state) => ({ ...state, settings: { ...state.settings,
    destination: { stores: ['amazon'], categories: ['Hardware'], max_price: 300, min_discount: 15 } } }));
  assert.equal(await destinationAllows(config, owner, { store_slug: 'amazon', category: 'Hardware', current_price: 200, discount_pct: 21 }), true);
  assert.equal(await destinationAllows(config, owner, { store_slug: 'amazon', category: 'Hardware', current_price: 200, discount_pct: null }), false);
});
