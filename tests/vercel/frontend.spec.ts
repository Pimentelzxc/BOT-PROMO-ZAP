import { test, expect } from '@playwright/test';

const api = 'https://api.vorka.example';
const project = 'https://mockproject.supabase.co';
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'teste@example.com',
  aud: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-12-06T00:00:00Z',
};
const token = `e30.${Buffer.from(JSON.stringify({ sub: user.id, exp: 2208988800, role: 'authenticated' })).toString('base64url')}.test`;
const session = {
  access_token: token,
  refresh_token: 'exclusivo-de-teste',
  expires_at: 2208988800,
  expires_in: 3600,
  token_type: 'bearer',
  user,
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=', 'base64');

test('build para Vercel usa API externa no login, sessão e download autorizado', async ({ page }) => {
  const requests: { path: string; authorization?: string }[] = [];
  const localApi: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('http://127.0.0.1:5176/api')) localApi.push(request.url());
  });
  await page.route(`${project}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/token')) return route.fulfill({ json: session });
    if (url.pathname.endsWith('/user')) return route.fulfill({ json: user });
    return route.fulfill({ json: {} });
  });
  await page.route(`${api}/api/**`, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    requests.push({ path: pathname, authorization: request.headers().authorization });
    if (pathname === '/api/config') return route.fulfill({ json: {
      configured: true, supabaseUrl: project, supabaseAnonKey: 'sb_publishable_EXCLUSIVA_DE_TESTE',
    } });
    if (pathname.endsWith('/image')) return route.fulfill({ body: png, contentType: 'image/png' });
    if (pathname === '/api/dashboard') return route.fulfill({ json: {} });
    if (pathname === '/api/discovery/offers') return route.fulfill({ json: { total: 1, items: [{
      id: '33333333-3333-4333-8333-333333333333',
      store_slug: 'pichau', source_kind: 'manual', title: 'Produto exclusivo de teste de implantação',
      original_url: 'https://www.pichau.com.br/produto-fixture',
      image_url: `data:image/png;base64,${png.toString('base64')}`,
      current_price: 199.9, previous_price: null, cash_price: null,
      installment_total: null, installment_count: null, price_basis: 'standard',
      discount_pct: null, historical_low_now: false, rating: null, available: true,
      category: 'Hardware', relevance_score: 0, score_details: {},
      affiliate_url: null, affiliate_verified: false, promotional_description: '',
      favorite: false, discarded: false, published_at: null, publication_method: null,
      discovered_at: '2026-12-06T10:00:00Z', last_checked_at: '2026-12-06T10:00:00Z',
      can_download_image: true,
    }] } });
    return route.fulfill({ status: 404, json: { error: 'Endpoint fora do cenário de teste.' } });
  });
  await page.goto('/#explore');
  await expect.poll(() => requests.some((r) => r.path === '/api/config')).toBe(true);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByLabel('E-mail', { exact: true }).fill(user.email);
  await page.getByLabel('Senha', { exact: true }).fill('senha-exclusiva-fixture');
  await page.getByRole('button', { name: 'Entrar na minha central', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Produto exclusivo de teste de implantação' })).toBeVisible();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar imagem', exact: true }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('vorka-33333333-3333-4333-8333-333333333333.png');
  expect(await download.failure()).toBeNull();
  for (const path of ['/api/dashboard', '/api/discovery/offers', '/api/discovery/offers/33333333-3333-4333-8333-333333333333/image']) {
    expect(requests.some((r) => r.path === path && r.authorization === `Bearer ${token}`)).toBe(true);
  }
  expect(localApi).toEqual([]);
});

test('API externa indisponível apresenta erro sem simular conexão', async ({ page }) => {
  await page.route(`${api}/api/**`, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('Sem conexão com o servidor. Confira sua rede e se a API está ligada.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Visão geral.' })).toBeVisible();
});
