import { test, expect } from '@playwright/test';

test('oferta encaminhada abre rascunho com afiliação e só chega à simulação após revisão', async ({ page }) => {
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'fixture@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {} };
  const token = 'e30.' + Buffer.from(JSON.stringify({ sub: user.id, exp: 2208988800, role: 'authenticated' })).toString('base64url') + '.test';
  await page.addInitScript((state) => localStorage.setItem('sb-mockproject-auth-token', JSON.stringify(state)), { user, access_token: token, refresh_token: 'fixture', expires_at: 2208988800 });
  await page.route('https://mockproject.supabase.co/**', (route) => route.abort());
  await page.route('**/api/config', (route) => route.fulfill({ json: { configured: true, supabaseUrl: 'https://mockproject.supabase.co', supabaseAnonKey: 'sb_publishable_fixture' } }));
  const url = 'https://www.amazon.com.br/dp/B012345678';
  const id = '22222222-2222-4222-8222-222222222222';
  const affiliate = `${url}?tag=vorkateste-20`;
  let published = 0;
  let created = false;
  await page.route('**/api/offer-inbox/group', (route) => {
    if (route.request().method() === 'POST') created = true;
    return route.fulfill({ json: { available: true, group: created ? { name: 'Vorka Promo • Entrada' } : null } });
  });
  await page.route('**/api/offer-inbox/messages', (route) => route.fulfill({ json: { items: [{ url, store: 'amazon', received_at: '2026-12-08T12:00:00Z' }] } }));
  await page.route('**/api/offer-inbox/prepare', (route) => {
    expect(route.request().postDataJSON()).toEqual({ url });
    return route.fulfill({ json: { original_url: url, marketplace_slug: 'amazon', affiliate_url: affiliate, title: '', current_price: null, image_url: '', notice: 'Confira os dados na loja.' } });
  });
  await page.route('**/api/settings', (route) => route.fulfill({ json: { signature: 'VORKA' } }));
  await page.route('**/api/templates', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/offers', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ affiliate_url: affiliate, title: 'Controle sem fio', current_price: 189.90 });
    return route.fulfill({ json: { id } });
  });
  await page.route('**/api/queue?*', (route) => route.fulfill({ json: { total: 1, items: [{ id, status: 'awaiting_approval', attempts: 0, offers: { id, title: 'Controle sem fio', current_price: 189.9, marketplace_slug: 'amazon' } }] } }));
  await page.route('**/api/offers/*/message', (route) => route.fulfill({ json: { message: 'Controle sem fio', proof: 'fixture-proof', click_publish_eligible: true } }));
  await page.route('**/api/whatsapp/manual', (route) => route.fulfill({ json: { available: true, configured: true, test_mode: true, channel: '123456@newsletter' } }));
  await page.route('**/api/queue/*/publish', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ dry_run: true });
    published++;
    return route.fulfill({ json: { kind: 'simulated', message: 'Simulação concluída.' } });
  });
  await page.goto('/#offer-inbox');
  await page.getByRole('button', { name: 'Criar grupo de entrada' }).click();
  await page.getByRole('row').filter({ hasText: 'Amazon' }).getByRole('button', { name: 'Preparar oferta' }).click();
  await expect(page.getByRole('textbox', { name: 'Link de afiliado', exact: false })).toHaveValue(affiliate);
  await expect(page.getByText('Confira os dados na loja.')).toBeVisible();
  await page.getByLabel('Título da oferta', { exact: false }).fill('Controle sem fio');
  await page.getByLabel('Preço atual', { exact: false }).fill('189.90');
  await page.getByLabel('Verifiquei o preço', { exact: false }).check();
  await page.getByRole('button', { name: 'Salvar e conferir envio' }).click();
  await expect(page.getByRole('dialog', { name: 'Publicar no seu canal' })).toBeVisible();
  expect(published).toBe(0);
  await page.getByLabel('Revisei o preço', { exact: false }).check();
  await page.getByRole('button', { name: 'Simular publicação — sem envio' }).click();
  await expect(page.getByText('Simulação concluída.')).toBeVisible();
  expect(published).toBe(1);
});

test('vitrine pública filtra ofertas e exibe link de afiliado sem formulário de login', async ({ page }) => {
  await page.route('**/api/storefront/vorkapromo', (route) => route.fulfill({ json: {
    brand: { name: 'Vorka da comunidade', logo_url: '', accent: '#822deb' },
    site: { enabled: true, slug: 'vorkapromo', description: 'Escolhas da Vorka', cover_url: '', channel_url: '' },
    offers: [
      { id: '1', title: 'Controle sem fio', category: 'Games', current_price: 189.9, marketplace_slug: 'amazon', affiliate_url: 'https://www.amazon.com.br/dp/B012345678?tag=vorkateste-20', coupon: 'GAME' },
      { id: '2', title: 'Fone Bluetooth', category: 'Eletrônicos', current_price: 90, marketplace_slug: 'shopee', affiliate_url: 'https://s.shopee.com.br/fixture', coupon: '' },
    ],
  } }));
  await page.goto('/#vitrine/vorkapromo');
  await expect(page.getByRole('heading', { name: 'Vorka da comunidade' })).toBeVisible();
  await page.getByLabel('Com cupom').check();
  await expect(page.getByRole('heading', { name: 'Fone Bluetooth' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ver na loja' })).toHaveAttribute('href', /tag=vorkateste-20/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
