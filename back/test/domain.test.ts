import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalUrl,
  mercadoLivreId,
  offerSchema,
  renderMessage,
  settingsSchema,
} from '../src/domain.js';
import { seal, unseal } from '../src/crypto.js';

const offer = {
  title: 'Produto verificado',
  original_url: 'https://loja.example/produto',
  affiliate_url: 'https://loja.example/afiliado/123',
  image_url: '',
  original_price: null,
  current_price: 199.9,
  coupon: '',
  description: '',
  category: 'Games',
  marketplace_slug: 'mercado-livre',
  scheduled_at: null,
  price_verified: true,
};
test('ofertas exigem preços válidos, HTTPS e confirmação de verificação', () => {
  assert.equal(offerSchema.parse(offer).current_price, 199.9);
  for (const changes of [
    { current_price: 0 },
    { current_price: 3.456 },
    { original_price: 100 },
    { affiliate_url: 'javascript:alert(1)' },
    { original_url: 'http://loja.example' },
    { price_verified: false },
    { scheduled_at: '2020-01-01T00:00:00Z' },
    { user_id: 'intruso' },
  ]) {
    assert.equal(
      offerSchema.safeParse({ ...offer, ...changes }).success,
      false,
      JSON.stringify(changes),
    );
  }
});
test('mensagens omitem cupom e preço original indisponíveis e preservam aviso de afiliado', () => {
  const message = renderMessage(offer);
  assert.match(message, /199,90/);
  assert.doesNotMatch(message, /Cupom:|De:|undefined|null|\{\{/);
  assert.match(message, /podemos receber uma comissão/);
  const custom = renderMessage(
    { ...offer, coupon: 'VORKA10', original_price: 299.9 },
    '{{title}}\n{{original_price}}\n{{coupon}}\n{{link}}',
    'Assinatura',
    'https://vorka.example/r/abc',
  );
  assert.match(custom, /VORKA10/);
  assert.match(custom, /299,90/);
  assert.match(custom, /vorka.example\/r\/abc/);
});
test('links de afiliado não são alterados pelo gerador', () => {
  assert.match(renderMessage(offer), /https:\/\/loja.example\/afiliado\/123/);
  assert.equal(
    canonicalUrl('https://loja.example/produto?utm_source=a&variant=blue#detalhes'),
    'https://loja.example/produto?variant=blue',
  );
});
test('importação aceita somente anúncios do host autorizado e rejeita catálogo e links curtos', () => {
  assert.equal(
    mercadoLivreId('https://produto.mercadolivre.com.br/MLB-8642097530-produto-_JM'),
    'MLB8642097530',
  );
  for (const value of [
    'https://127.0.0.1/MLB8642097530',
    'https://mercadolivre.com.br.evil.example/MLB8642097530',
    'https://www.mercadolivre.com.br/produto/p/MLB8642097530',
    'https://meli.la/abc',
  ])
    assert.throws(() => mercadoLivreId(value));
});
test('credenciais AES-GCM ficam vinculadas ao dono e detectam adulteração', () => {
  const key = 'a'.repeat(64);
  const token = 'TOKEN_PRIVADO_DE_TESTE';
  const encrypted = seal(token, key, 'usuario:mercado-livre');
  assert.ok(!encrypted.includes(token));
  assert.equal(unseal(encrypted, key, 'usuario:mercado-livre'), token);
  assert.throws(() => unseal(encrypted, key, 'outro:mercado-livre'));
  assert.throws(() => unseal(encrypted, 'b'.repeat(64), 'usuario:mercado-livre'));
});
test('configurações recusam automação não implementada e intervalos inválidos', () => {
  const settings = {
    channel_name: 'Vorka',
    signature: 'Vorka',
    daily_limit: 20,
    interval_minutes: 15,
    retention_days: 30,
    start_hour: 8,
    end_hour: 22,
    timezone: 'America/Sao_Paulo',
    manual_approval: true,
  };
  assert.equal(settingsSchema.safeParse(settings).success, true);
  assert.equal(settingsSchema.safeParse({ ...settings, manual_approval: false }).success, false);
  assert.equal(settingsSchema.safeParse({ ...settings, end_hour: 7 }).success, false);
});
