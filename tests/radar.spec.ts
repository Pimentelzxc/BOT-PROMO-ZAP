import { test, expect, type Page } from '@playwright/test';
const owner = '11111111-1111-4111-8111-111111111111';
const monitorId = '55555555-5555-4555-8555-555555555555';
const matchId = '66666666-6666-4666-8666-666666666666';
const offerId = '33333333-3333-4333-8333-333333333333';
async function session(page: Page) {
  // A fixture possui datas fixas; preserve a janela de atualidade do comparador.
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  await page.route('**/favicon.ico', (route) => route.abort());
  const body = Buffer.from(
    JSON.stringify({ sub: owner, exp: 2208988800, role: 'authenticated' }),
  ).toString('base64url');
  await page.addInitScript(
    (value) => localStorage.setItem('sb-mockproject-auth-token', JSON.stringify(value)),
    {
      access_token: `e30.${body}.test`,
      refresh_token: 'teste',
      expires_at: 2208988800,
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: owner,
        email: 'teste@example.com',
        aud: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: '2026-12-06T00:00:00Z',
      },
    },
  );
  await page.route('https://mockproject.supabase.co/**', (route) => route.abort());
  await page.route('**/api/config', (route) =>
    route.fulfill({
      json: {
        configured: true,
        supabaseUrl: 'https://mockproject.supabase.co',
        supabaseAnonKey: 'sb_publishable_EXCLUSIVA_DE_TESTE',
      },
    }),
  );
}
const monitor = {
  id: monitorId,
  name: 'Monitor exclusivo de teste',
  model: 'RTX 5060 Ti',
  brand: '',
  gtin: null,
  mpn: '',
  direct_url: '',
  keywords: ['RTX 5060 Ti'],
  required_specs: ['16GB'],
  negative_keywords: ['8GB'],
  category: 'Hardware',
  target_price: 2300,
  min_discount: 0,
  stores: ['pichau', 'kabum'],
  frequency_minutes: 30,
  condition: 'new',
  priority: 'high',
  active: true,
  auto_publish_enabled: false,
  version: 1,
  last_run_at: null,
  running_until: null,
  next_run_at: '2026-12-06T10:00:00Z',
  failures: {},
};
const result = {
  id: matchId,
  monitor_id: monitorId,
  discovered_offer_id: offerId,
  monitor_name: monitor.name,
  target_price: 2300,
  min_discount: 0,
  current_score: 60,
  history_confidence: 'limited_history',
  history_samples: 2,
  reference_price: null,
  verified_discount: null,
  previous_comparable_price: 2400,
  identity_key: 'gtin:08642097530128',
  identity_method: 'gtin',
  identity_confidence: 'high',
  payment_key: 'pix|-|no-coupon|new|BRL',
  history_key: 'pix|version1',
  current_match: true,
  monitor_active: true,
  can_download_image: false,
  cross_store_comparable: true,
  comparable_min_price: 2200,
  last_checked_at: '2026-12-06T10:00:00Z',
  offer: {
    id: offerId,
    title: 'RTX 5060 Ti 16GB exclusiva de teste',
    store_slug: 'pichau',
    source_kind: 'scraping',
    original_url: 'https://www.pichau.com.br/produto-teste',
    image_url: null,
    current_price: 2200,
    cash_price: null,
    installment_total: null,
    installment_count: null,
    item_condition: 'new',
    payment_method: 'pix',
    coupon_code: null,
    coupon_required: false,
    available: true,
    affiliate_url: null,
    published_at: null,
    favorite: false,
    promotional_description: null,
  },
};
test('Radar sem conta permite preparar monitor e exibe páginas sem números fictícios', async ({
  page,
}, info) => {
  await page.goto('/#radar');
  await expect(page.getByRole('heading', { name: 'Radar de Preços.' })).toBeVisible();
  await expect(page.locator('.stat-card > strong').first()).toHaveText('—');
  await page.getByRole('button', { name: 'Novo monitor', exact: true }).click();
  await page.getByLabel('Nome do produto', { exact: true }).fill('RTX 5060 Ti 16GB');
  await expect(page.getByLabel('Intervalo desejado')).toHaveValue('30');
  await expect(page.getByRole('button', { name: /Salvar monitor/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('button', { name: 'Configurar Radar' }).click();
  await expect(page.getByText('100/100', { exact: true })).toBeVisible();
  await page.getByLabel('Histórico', { exact: true }).fill('40');
  await expect(page.getByText('120/100', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.screenshot({ path: `artifacts/radar-${info.project.name}.png`, fullPage: true });
  for (const [route, heading] of [
    ['comparator', 'Comparador.'],
    ['history', 'Histórico de Preços.'],
    ['alerts', 'Alertas.'],
  ]) {
    await page.goto('/#' + route);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});
test('Radar salva filtros do monitor e abre oferta exata pelo alerta com fixture', async ({
  page,
}, info) => {
  await session(page);
  let saved: any;
  const patches: any[] = [];
  let resultsQuery = '';
  await page.route('**/api/radar/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/monitors') && route.request().method() === 'POST') {
      saved = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { id: monitorId } });
    }
    if (url.pathname.endsWith('/monitors'))
      return route.fulfill({ json: { items: [monitor], total: 1 } });
    if (url.pathname.endsWith('/summary'))
      return route.fulfill({ json: { active: 1, matches: 1, target_hits: 1, unread_alerts: 1 } });
    if (url.pathname.endsWith('/status')) return route.fulfill({ json: { worker_enabled: false } });
    if (url.pathname.endsWith('/results')) {
      resultsQuery = url.search;
      return route.fulfill({ json: { items: [result], total: 1 } });
    }
    if (url.pathname.includes('/alerts/') && route.request().method() === 'PATCH') {
      patches.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname.endsWith('/alerts'))
      return route.fulfill({
        json: {
          items: [
            {
              id: '77777777-7777-4777-8777-777777777777',
              monitor_id: monitorId,
              discovered_offer_id: offerId,
              kind: 'target_hit',
              title: monitor.name,
              detail: 'Fixture exclusiva dos testes',
              created_at: '2026-12-06T10:00:00Z',
              read_at: null,
              archived_at: null,
              delivery_status: 'disabled',
            },
          ],
          total: 1,
        },
      });
    return route.fulfill({ json: {} });
  });
  await page.goto('/#radar');
  await page.getByRole('button', { name: 'Novo monitor', exact: true }).click();
  await page.getByLabel('Nome do produto', { exact: true }).fill('RTX 5060 Ti 16GB');
  await page.getByLabel('Palavras-chave obrigatórias', { exact: false }).fill('RTX 5060 Ti');
  await page.getByLabel('Especificações obrigatórias', { exact: false }).fill('16GB');
  await page.getByLabel('Palavras-chave negativas', { exact: false }).fill('8GB\ndefeito');
  await page.getByRole('button', { name: /Salvar monitor/ }).click();
  await expect.poll(() => saved?.required_specs).toEqual(['16GB']);
  expect(saved.negative_keywords).toEqual(['8GB', 'defeito']);
  expect(saved.frequency_minutes).toBe(30);
  await page.goto('/#alerts');
  await expect(page.getByText('Fixture exclusiva dos testes')).toBeVisible();
  await page.getByRole('button', { name: 'Marcar como lido', exact: true }).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ read: true });
  await page.getByRole('button', { name: 'Abrir oferta', exact: true }).click();
  await expect(page.getByRole('heading', { name: result.offer.title })).toBeVisible();
  expect(resultsQuery).toContain('offer_id=' + offerId);
  await expect(page.getByRole('button', { name: 'Baixar imagem autorizada' })).toBeDisabled();
  await expect(page.getByText('Histórico insuficiente · confiança limitada')).toBeVisible();
  await page.screenshot({
    path: `artifacts/radar-ofertas-${info.project.name}.png`,
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('Comparador destaca mínimo validado e histórico Recharts troca período e pagamento', async ({
  page,
}, info) => {
  await session(page);
  let historyQuery = '';
  await page.route('**/api/radar/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/monitors'))
      return route.fulfill({ json: { items: [monitor], total: 1 } });
    if (url.pathname.endsWith('/results'))
      return route.fulfill({ json: { items: [result], total: 1 } });
    if (url.pathname.endsWith('/history')) {
      historyQuery = url.search;
      const series = [
        {
          discovered_offer_id: offerId,
          store_slug: 'pichau',
          payment_key: result.history_key,
          day: '2026-12-05',
          last_price: 2400,
          min_price: 2400,
          max_price: 2400,
          price_sum: 2400,
          sample_count: 1,
          available: true,
        },
        {
          discovered_offer_id: offerId,
          store_slug: 'pichau',
          payment_key: result.history_key,
          day: '2026-12-06',
          last_price: 2200,
          min_price: 2200,
          max_price: 2200,
          price_sum: 2200,
          sample_count: 1,
          available: true,
        },
      ];
      return route.fulfill({
        json: {
          history_key: result.history_key,
          series,
          stats: [
            {
              discovered_offer_id: offerId,
              store_slug: 'pichau',
              min_price: 2200,
              max_price: 2400,
              average_price: 2300,
              latest_price: 2200,
              samples: 2,
              last_checked_at: '2026-12-06T10:00:00Z',
            },
          ],
          options: [
            {
              payment_key: result.history_key,
              payment_method: 'pix',
              item_condition: 'new',
              observed_title: result.offer.title,
            },
            {
              payment_key: 'cash|version2',
              payment_method: 'cash',
              item_condition: 'new',
              observed_title: result.offer.title,
            },
          ],
        },
      });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/#comparator?monitor=' + monitorId);
  await expect(page.getByText('Menor comparável', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: /PIX/ }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Histórico de Pichau', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Gráfico de preços observados em 30 dias' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '90 dias', exact: true }).click();
  await expect.poll(() => historyQuery).toContain('days=90');
  await page
    .getByLabel('Pagamento e versão observada', { exact: false })
    .selectOption('cash|version2');
  await expect.poll(() => historyQuery).toContain('payment_key=cash%7Cversion2');
  await page.screenshot({
    path: `artifacts/radar-historico-${info.project.name}.png`,
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
