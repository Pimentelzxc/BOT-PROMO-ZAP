import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchProduct,
  monitorSchema,
  defaultWeights,
  scoreRadar,
  paymentKey,
  renderRadarMessage,
  weightsSchema,
  alertConditions,
} from '../src/radar/domain.js';
const monitor = monitorSchema.parse({
  name: 'RTX 5060 Ti 16GB',
  keywords: ['RTX 5060 Ti'],
  required_specs: ['16GB'],
  negative_keywords: ['8GB', 'defeito', 'caixa vazia', 'sucata'],
  brand: '',
  model: 'RTX 5060 Ti',
  category: 'Hardware',
  target_price: 2300,
  min_discount: 0,
  stores: ['pichau', 'amazon'],
  frequency_minutes: 30,
  condition: 'new',
  priority: 'high',
  active: true,
  auto_publish_enabled: false,
});
const offer = {
  title: 'Placa de vídeo RTX5060 TI 16 GB',
  item_condition: 'new',
  store_slug: 'pichau',
  original_url: 'https://www.pichau.com.br/produto',
  price_basis: 'cash',
  payment_method: 'cash',
  current_price: 2200,
};
test('Radar distingue capacidades, modelo, variante, condição e termos negativos', () => {
  assert.equal(matchProduct(monitor, offer).compatible, true);
  for (const changes of [
    { title: 'RTX 5060 Ti 8GB' },
    { title: 'RTX 5060 Ti 16GB com defeito' },
    { title: 'Caixa vazia RTX 5060 Ti 16GB' },
    { title: 'RTX 5060 16GB' },
    { title: 'RTX 5060 Ti Super 16GB' },
    { item_condition: 'used' },
    { item_condition: 'unknown' },
    { price_basis: 'variant_minimum' },
  ])
    assert.equal(
      matchProduct(monitor, { ...offer, ...changes }).compatible,
      false,
      JSON.stringify(changes),
    );
});
test('SKU permanece local e modalidades de PIX, cupom e parcelas são distintas', () => {
  assert.notEqual(paymentKey(offer), paymentKey({ ...offer, payment_method: 'pix' }));
  assert.notEqual(
    paymentKey(offer),
    paymentKey({ ...offer, coupon_required: true, coupon_code: 'PROMO10' }),
  );
  assert.notEqual(
    paymentKey({ ...offer, payment_method: 'installment', installment_count: 6 }),
    paymentKey({ ...offer, payment_method: 'installment', installment_count: 12 }),
  );
  assert.notEqual(
    matchProduct(monitor, { ...offer, sku: '123' }).identity.key,
    matchProduct(monitor, { ...offer, store_slug: 'amazon', sku: '123' }).identity.key,
  );
});
test('pesos somam 100 e falta de histórico limita a confiança sem inventar redução', () => {
  assert.equal(weightsSchema.safeParse(defaultWeights).success, true);
  assert.equal(weightsSchema.safeParse({ ...defaultWeights, history: 40 }).success, false);
  const score = scoreRadar({
    price: 2200,
    reference: 3000,
    peerPrice: null,
    target: 2300,
    available: true,
    checkedAt: new Date().toISOString(),
    compatible: true,
    rating: null,
    historySamples: 0,
    historyDays: 0,
  });
  assert.equal(score.confidence, 'limited_history');
  assert.equal(score.verified_discount, null);
  assert.equal(score.components.history, 0);
  assert.ok(score.score <= 100);
  assert.equal(monitorSchema.safeParse({ ...monitor, frequency_minutes: 5 }).success, false);
});
test('template omite referência sem confiança, identifica PIX e inclui comissão quando aplicável', () => {
  const text = renderRadarMessage(
    { ...offer, payment_method: 'pix', affiliate_url: 'https://www.pichau.com.br/afiliado' },
    { score: 80, verified_discount: null, reference_price: 3000 },
  );
  assert.match(text, /PIX/);
  assert.match(text, /comissão/);
  assert.doesNotMatch(text, /3\.000|Referência observada|undefined/);
});

test('alertas exigem verificação recente e expiração confirmada; rótulo amigável não substitui modelo', () => {
  const now = Date.now();
  const stats = { samples: 3, min_price: 2400 };
  const fresh = {
    ...offer,
    available: true,
    last_checked_at: new Date(now).toISOString(),
    coupon_code: 'NOVO10',
  };
  assert.equal(alertConditions(fresh, monitor, stats, 15, undefined, now).target_hit, true);
  assert.equal(alertConditions(fresh, monitor, stats, 15, undefined, now).expiring, false);
  const expired = { ...fresh, offer_expires_at: new Date(now - 60000).toISOString() };
  assert.equal(matchProduct(monitor, expired).compatible, false);
  assert.equal(alertConditions(expired, monitor, stats, 15, undefined, now).target_hit, false);
  const stale = alertConditions(
    { ...fresh, last_checked_at: new Date(now - 86400000 * 2).toISOString() },
    monitor,
    stats,
    15,
    undefined,
    now,
  );
  assert.equal(Object.values(stale).some(Boolean), false);
  assert.equal(
    alertConditions(
      { ...fresh, offer_expires_at: new Date(now + 1800000).toISOString() },
      monitor,
      stats,
      15,
      undefined,
      now,
    ).expiring,
    true,
  );
  assert.equal(
    matchProduct({ ...monitor, name: 'Meu alvo favorito', keywords: [] }, offer).compatible,
    true,
  );
});
