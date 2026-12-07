import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  autoBlockReasons,
  candidateSchema,
  gtinKey,
  relevanceScore,
  storeSettingsSchema,
  defaultStoreSettings,
} from '../src/discovery/domain.js';
import { decimalPrice, extractProducts } from '../src/discovery/scraping.js';
import { normalizeAmazon, normalizeShopee } from '../src/discovery/official.js';
import { allowedPublicUrl, isPublicAddress, NetworkBudget } from '../src/discovery/network.js';
import { createPublisher } from '../src/discovery/publisher.js';
import type { Config } from '../src/config.js';

test('permissões de coleta e publicação são independentes e scraping nunca autoriza envio', () => {
  const settings = {
    ...defaultStoreSettings,
    mode: 'scraping',
    collection_enabled: true,
    collection_authorized: true,
    authorization_note: 'Autorização exclusiva de teste',
  };
  assert.equal(storeSettingsSchema.safeParse(settings).success, true);
  assert.equal(
    storeSettingsSchema.safeParse({ ...settings, auto_publish_enabled: true }).success,
    false,
  );
  const reasons = autoBlockReasons(
    {
      source_kind: 'scraping',
      store_slug: 'kabum',
      current_price: 99,
      available: true,
      affiliate_url: 'https://loja.example/afiliado',
      affiliate_verified: true,
      last_checked_at: new Date().toISOString(),
    },
    { ...settings, auto_publish_enabled: true },
  );
  assert.ok(reasons.some((reason) => reason.includes('manual')));
});
test('pontuação tem limite fixo; dados ausentes não se tornam avaliações ou descontos', () => {
  assert.equal(
    relevanceScore({
      discount: null,
      price: 100,
      comparisonPrice: null,
      rating: null,
      available: null,
      categoryRelevant: false,
      checkedAt: new Date().toISOString(),
    }).score,
    10,
  );
  assert.equal(
    relevanceScore({
      discount: 40,
      price: 80,
      comparisonPrice: 100,
      rating: 5,
      available: true,
      categoryRelevant: true,
      checkedAt: new Date().toISOString(),
    }).score,
    100,
  );
  assert.equal(gtinKey('036000291452'), 'gtin:00036000291452');
  assert.equal(gtinKey('036000291453'), null);
});
test('parser usa dados estruturados sem transformar preço riscado em desconto', () => {
  const html = `<del>R$ 9.999,00</del><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Produto de teste', url: 'https://www.kabum.com.br/produto/123', offers: { '@type': 'Offer', price: '199.90', priceCurrency: 'BRL', availability: 'https://schema.org/InStock' } })}</script>`;
  const item = extractProducts(html, 'https://www.kabum.com.br/produto/123')[0];
  assert.equal(item.current_price, 199.9);
  assert.equal(item.store_reference_price, null);
  assert.equal(item.rating, null);
  assert.equal(item.cash_price, null);
  assert.equal(item.available, true);
  assert.equal(decimalPrice('R$ 1.234,56'), 1234.56);
  assert.equal(decimalPrice('Consulte condições'), null);
  assert.equal(decimalPrice('1.234'), null);
  assert.equal(candidateSchema.safeParse({ ...item, current_price: 3.456 }).success, false);
  const aggregate = extractProducts(
    html.replace('"price":"199.90"', '"lowPrice":"199.90"'),
    'https://www.kabum.com.br/produto/123',
  )[0];
  assert.equal(aggregate.price_basis, 'variant_minimum');
});
test('normalizadores oficiais não inventam estoque nem fabricam links', () => {
  const item = normalizeAmazon(
    {
      asin: 'B012345678',
      detailPageURL: 'https://www.amazon.com.br/dp/B012345678?tag=teste-20',
      itemInfo: { title: { displayValue: 'Produto oficial de teste' } },
      offersV2: {
        listings: [
          {
            price: {
              money: { amount: 100, currency: 'BRL' },
              savingBasis: { money: { amount: 200 } },
            },
            availability: { type: 'INSTOCK' },
          },
        ],
      },
    },
    'teste-20',
  );
  assert.equal(item?.available, true);
  assert.equal(item?.affiliate_verified, true);
  assert.equal(item?.store_reference_price, 200);
  const shopee = normalizeShopee({
    itemId: 123,
    shopId: 456,
    productName: 'Produto de teste Shopee',
    productLink: 'https://shopee.com.br/product/456/123',
    offerLink: 'https://s.shopee.com.br/abc',
    priceMin: '50',
    priceMax: '80',
  });
  assert.equal(shopee?.available, null);
  assert.equal(shopee?.price_basis, 'variant_minimum');
  assert.ok(candidateSchema.safeParse({ ...item, current_price: 0 }).success === false);
});
test('rede bloqueia IPs locais, URLs privadas, hosts disfarçados e redirects implícitos', () => {
  for (const ip of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '192.168.1.1',
    '::1',
    '::ffff:127.0.0.1',
    'fc00::1',
  ])
    assert.equal(isPublicAddress(ip), false, ip);
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.throws(() =>
    allowedPublicUrl('https://www.kabum.com.br.evil.example/produto', ['www.kabum.com.br']),
  );
  assert.throws(() =>
    allowedPublicUrl('https://admin:senha@www.kabum.com.br/produto', ['www.kabum.com.br']),
  );
});
test('orçamento limita concorrência global e serializa consultas do mesmo host', async () => {
  const budget = new NetworkBudget(2);
  let active = 0;
  let maximum = 0;
  let sameHost = 0;
  let maxSame = 0;
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      budget.run(i < 4 ? 'mesmo.example' : `${i}.example`, 0, async () => {
        active++;
        maximum = Math.max(maximum, active);
        if (i < 4) {
          sameHost++;
          maxSame = Math.max(maxSame, sameHost);
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (i < 4) sameHost--;
        active--;
      }),
    ),
  );
  assert.equal(maximum, 2);
  assert.equal(maxSame, 1);
});

const publisherConfig: Config = {
  port: 3001,
  origin: 'http://localhost:5173',
  publicBaseUrl: 'https://vorka.example',
  supabaseUrl: '',
  anonKey: '',
  adminEmails: [],
  encryptionKey: '',
  serviceRoleKey: '',
  trustProxy: false,
  discovery: {
    workerEnabled: true,
    feedHosts: [],
    evolutionUrl: 'https://provedor.example',
    evolutionKey: 'chave-exclusiva-teste',
    evolutionInstance: 'teste',
    channelJid: '123456@newsletter',
    channelVerified: true,
    mediaVerified: false,
  },
};
test('provedor envia somente para canal validado e identifica aceite sem inventar entrega', async (t) => {
  let payload: any;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).includes('/connectionState/'))
      return new Response(JSON.stringify({ instance: { state: 'open' } }), {
        headers: { 'content-type': 'application/json' },
      });
    assert.equal(String(input), 'https://provedor.example/message/sendText/teste');
    payload = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({ key: { id: 'id-do-provedor', remoteJid: '123456@newsletter' } }),
      { headers: { 'content-type': 'application/json' } },
    );
  });
  const result = await createPublisher(publisherConfig).send('Mensagem exclusivamente de teste',null,{beforeSend:async()=>true});
  assert.equal(result.kind, 'accepted');
  assert.equal(payload.number, '123456@newsletter');
  assert.equal(payload.linkPreview, false);
  assert.equal(
    createPublisher({
      ...publisherConfig,
      discovery: { ...publisherConfig.discovery!, channelJid: '123@g.us' },
    }).enabled,
    false,
  );
  assert.equal(
    createPublisher({
      ...publisherConfig,
      discovery: { ...publisherConfig.discovery!, channelVerified: false },
    }).enabled,
    false,
  );
});
test('timeout de envio permanece incerto e não é tratado como falha segura para repetir', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    if (String(input).includes('/connectionState/'))
      return new Response(JSON.stringify({ instance: { state: 'open' } }), {
        headers: { 'content-type': 'application/json' },
      });
    throw new Error('timeout de teste');
  });
  assert.equal(
    (await createPublisher(publisherConfig).send('Mensagem de teste',null,{beforeSend:async()=>true})).kind,
    'uncertain',
  );
});
