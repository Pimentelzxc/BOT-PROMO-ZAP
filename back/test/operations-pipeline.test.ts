import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seal } from '../src/crypto.js';
import { runAutomationTest } from '../src/operations/test-runner.js';
import { defaultRadarSettings } from '../src/radar/domain.js';
import type { Config } from '../src/config.js';
const owner = '11111111-1111-4111-8111-111111111111';
const config = {
  adminEmails: ['admin@example.com'],
  encryptionKey: 'a'.repeat(64),
  discovery: {
    evolutionUrl: 'https://provider.example',
    evolutionKey: 'key-test',
    evolutionInstance: 'instance',
    channelJid: '123@newsletter',
    channelVerified: true,
    mediaVerified: false,
  },
} as Config;
function fixture(store: string) {
  const official = store === 'amazon';
  const now = new Date().toISOString();
  const monitor = {
    id: '22222222-2222-4222-8222-222222222222',
    user_id: owner,
    name: 'RTX 5060 Ti 16GB',
    brand: '',
    model: 'RTX 5060 Ti',
    gtin: null,
    mpn: '',
    category: 'Hardware',
    target_price: 2300,
    min_discount: 0,
    stores: [store],
    frequency_minutes: 30,
    condition: 'new',
    priority: 'normal',
    active: true,
    auto_publish_enabled: false,
    version: 1,
    radar_keywords: [
      { kind: 'required', term: 'RTX 5060 Ti' },
      { kind: 'specification', term: '16GB' },
    ],
  };
  const source = {
    user_id: owner,
    store_slug: store,
    mode: official ? 'official_api' : 'scraping',
    collection_enabled: true,
    collection_authorized: true,
    auto_publish_enabled: official,
    frequency_minutes: 30,
    categories: [],
    keywords: [],
    min_price: 0,
    max_price: null,
    min_discount: 0,
    min_rating: 0,
    images_allowed: false,
  };
  Object.assign(source, {
    encrypted_credentials: seal(
      JSON.stringify({
        client_id: 'client-test',
        client_secret: 'secret-test',
        partner_tag: 'fixture-20',
      }),
      config.encryptionKey,
      `${owner}:discovery:${store}`,
    ),
  });
  const candidate = {
    id: '33333333-3333-4333-8333-333333333333',
    user_id: owner,
    external_id: 'B000TEST16',
    title: 'RTX 5060 Ti 16GB',
    store_slug: store,
    source_kind: official ? 'official_api' : 'scraping',
    original_url: official
      ? 'https://www.amazon.com.br/dp/B000TEST16'
      : 'https://www.pichau.com.br/fixture',
    current_price: 2200,
    available: true,
    affiliate_url: official ? 'https://www.amazon.com.br/dp/B000TEST16?tag=fixture-20' : null,
    affiliate_verified: official,
    last_checked_at: now,
    price_basis: 'standard',
    payment_method: 'unknown',
    item_condition: 'new',
    category: 'Hardware',
    rating: null,
  };
  const match = {
    id: '44444444-4444-4444-8444-444444444444',
    offer: candidate,
    current_score: 90,
    verified_discount: null,
    reference_price: null,
  };
  const writes: any[] = [];
  const calls: string[] = [];
  const tableData: Record<string, any[]> = {
    radar_monitors: [monitor],
    store_settings: [source],
    discovered_offers: [candidate],
    radar_results: [match],
    radar_settings: [{ ...defaultRadarSettings, min_publication_score: 0 }],
    all_publications: [],
  };
  const db: any = {
    rpc: async (name: string) => {
      calls.push(name);
      return {
        data:
          (
            {
              v1_store_contexts: [{ store_slug: store, context_hash: 'source-fixture' }],
              claim_radar_monitor: 'lease-fixture',
              radar_source_windows: [{ store_slug: store, last_collected_at: now }],
              record_discoveries: [candidate],
              radar_history_context: [],
              radar_peer_prices: [],
              save_radar_evaluations: [],
              auto_window_open: true,
            } as any
          )[name] ?? null,
        error: null,
      };
    },
    from: (table: string) => {
      let patch: any;
      const builder: any = {};
      for (const method of ['select', 'eq', 'in', 'overlaps', 'order', 'limit', 'gte', 'is', 'neq'])
        builder[method] = () => builder;
      builder.update = (value: any) => {
        patch = value;
        if (table === 'automation_test_runs') writes.push(structuredClone(value));
        return builder;
      };
      builder.then = (resolve: any, reject: any) =>
        Promise.resolve({ data: patch ? [] : tableData[table] || [], error: null }).then(
          resolve,
          reject,
        );
      builder.maybeSingle = builder.single = async () => ({
        data: tableData[table]?.[0] || null,
        error: null,
      });
      return builder;
    },
  };
  return { db, monitor, match, writes, calls };
}
test('V1 pipeline completo revalida, gera prévia e nunca chama envio ou fila real', async (t) => {
  const f = fixture('amazon');
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: unknown) => {
    const url = String(input);
    urls.push(url);
    let data: any;
    if (url.includes('/auth/o2/token')) data = { access_token: 'access-fixture', expires_in: 3600 };
    else if (url.includes('getItems'))
      data = {
        itemsResult: {
          items: [
            {
              asin: 'B000TEST16',
              detailPageURL: 'https://www.amazon.com.br/dp/B000TEST16?tag=fixture-20',
              itemInfo: { title: { displayValue: 'RTX 5060 Ti 16GB' } },
              offersV2: {
                listings: [
                  {
                    isBuyBoxWinner: true,
                    condition: { value: 'New' },
                    availability: { type: 'IN_STOCK' },
                    price: { money: { amount: 2200, currency: 'BRL' } },
                  },
                ],
              },
            },
          ],
        },
      };
    else if (url.includes('connectionState')) data = { instance: { state: 'open' } };
    else throw new Error('Chamada não permitida no teste');
    return new Response(JSON.stringify(data));
  });
  await runAutomationTest(f.db, config, owner, {
    id: 'run-test',
    run_token: 'token-test',
    monitor_id: f.monitor.id,
    store_slug: 'amazon',
  });
  const result = f.writes.at(-1);
  assert.equal(result.status, 'passed', JSON.stringify(result.steps));
  assert.equal(result.steps.length, 9);
  assert.match(result.preview, /2\.200,00/);
  assert.match(result.preview, /comissão/);
  assert.equal(
    urls.some((url) => url.includes('/message/')),
    false,
  );
  assert.equal(
    f.calls.some((name) => /enqueue_|claim_auto|finish_auto/.test(name)),
    false,
  );
});
test('V1 pipeline de loja retirada interrompe antes da prévia e do envio', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Scraping em cache não chama publicador');
  });
  const f = fixture('pichau');
  await runAutomationTest(f.db, config, owner, {
    id: 'run-test',
    run_token: 'token-test',
    monitor_id: f.monitor.id,
    store_slug: 'pichau',
  });
  const result = f.writes.at(-1);
  assert.equal(result.status, 'blocked');
  assert.equal(result.preview, null);
  assert.equal(result.steps.find((step: any) => step.key === 'collection').status, 'blocked');
  assert.equal(result.steps.find((step: any) => step.key === 'message').status, 'skipped');
  assert.equal(result.steps.find((step: any) => step.key === 'queue').status, 'skipped');
  assert.equal(result.steps.find((step: any) => step.key === 'send').status, 'skipped');
});
