import { test, expect, type Page } from '@playwright/test';

test('central sem configuração não inventa produtos e mantém filtros responsivos', async ({
  page,
}, info) => {
  await page.goto('/#explore');
  await expect(page.getByRole('heading', { name: 'Explorar Ofertas.' })).toBeVisible();
  await expect(
    page.getByText('Nenhum resultado fictício é exibido aqui.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await expect(page.getByLabel('Preço máximo (R$)', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Importar manualmente' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: `artifacts/explorar-${info.project.name}.png`, fullPage: true });
});
test('catálogo mostra cinco lojas e mantém feed da Magalu com publicação manual', async ({ page }, info) => {
  await page.goto('/#stores');
  await expect(page.getByRole('heading', { name: 'Lojas e automação.' })).toBeVisible();
  await page
    .locator('.store-selector')
    .getByRole('button', { name: /Magalu/ })
    .click();
  await expect(page.locator('.store-selector button')).toHaveCount(5);
  for (const name of ['Pichau', 'KaBuM!', 'Terabyte'])
    await expect(page.locator('.store-selector').getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
  await expect(page.getByLabel('Modalidade de integração').locator('option[value="scraping"]')).toHaveCount(0);
  await page.getByLabel('Modalidade de integração').selectOption('feed');
  await page.getByLabel('Permitir coleta', { exact: false }).check();
  await expect(page.getByLabel('Permitir publicação automática', { exact: false })).toBeDisabled();
  await expect(
    page.getByText('Este adaptador ainda não comprova todos os dados exigidos para envio.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salvar configurações' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: `artifacts/lojas-${info.project.name}.png`, fullPage: true });
});

// Fixtures exclusivas de testes de interface. Não são seeds nem integrações de produção.
async function fixtureSession(page: Page) {
  const body = Buffer.from(
    JSON.stringify({
      sub: '11111111-1111-4111-8111-111111111111',
      exp: 2208988800,
      role: 'authenticated',
    }),
  ).toString('base64url');
  await page.addInitScript(
    (session) => localStorage.setItem('sb-mockproject-auth-token', JSON.stringify(session)),
    {
      access_token: `e30.${body}.test`,
      refresh_token: 'refresh-de-teste',
      expires_at: 2208988800,
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: '11111111-1111-4111-8111-111111111111',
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
test('cards permitem revisão manual, filtros e favoritos com fixture identificada', async ({
  page,
}) => {
  await fixtureSession(page);
  const fixture = {
    id: '33333333-3333-4333-8333-333333333333',
    store_slug: 'pichau',
    source_kind: 'scraping',
    title: 'Produto fictício exclusivo de teste',
    original_url: 'https://www.pichau.com.br/produto-teste',
    image_url: null,
    current_price: 199.9,
    previous_price: 249.9,
    cash_price: null,
    installment_total: null,
    installment_count: null,
    price_basis: 'standard',
    store_reference_price: 399.9,
    reference_price: 249.9,
    discount_pct: 20,
    historical_low: 249.9,
    historical_low_now: true,
    history_count: 2,
    rating: null,
    available: true,
    category: 'Hardware',
    comparison_key: null,
    comparison_price: null,
    relevance_score: 43,
    score_details: {
      history: 17.5,
      comparison: 0,
      rating: 0,
      availability: 15,
      category: 0,
      freshness: 10,
    },
    affiliate_url: null,
    affiliate_verified: false,
    promotional_description: null,
    favorite: false,
    discarded: false,
    published_at: null,
    publication_method: null,
    discovered_at: '2026-12-06T10:00:00Z',
    last_checked_at: '2026-12-06T10:00:00Z',
    can_download_image: false,
  };
  const patches: any[] = [];
  let lastQuery = '';
  await page.route('**/api/discovery/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'PATCH') {
      const patch = request.postDataJSON();
      patches.push(patch);
      Object.assign(fixture, patch);
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname.endsWith('/history'))
      return route.fulfill({
        json: {
          history: [
            { id: 1, price: 249.9, price_basis: 'standard', observed_at: '2026-12-04T10:00:00Z' },
            { id: 2, price: 199.9, price_basis: 'standard', observed_at: '2026-12-06T10:00:00Z' },
          ],
          comparisons: [],
        },
      });
    if (url.pathname.endsWith('/message'))
      return route.fulfill({
        json: {
          message: 'Descrição exclusiva de teste',
          automatic_block_reasons: ['Origem restrita à divulgação manual.'],
        },
      });
    if (url.pathname.endsWith('/offers')) {
      lastQuery = url.search;
      return route.fulfill({ json: { items: [fixture], total: 1, page: 1 } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/#explore');
  await expect(page.getByRole('heading', { name: fixture.title })).toBeVisible();
  await expect(page.getByText('Scraping · manual', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Baixar imagem', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Adicionar aos favoritos', exact: true }).click();
  await expect.poll(() => patches.some((patch) => patch.favorite === true)).toBe(true);
  await page.getByRole('button', { name: 'Ver histórico de preços' }).click();
  await expect(page.getByRole('dialog')).toContainText('GTIN idêntico');
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('button', { name: 'Copiar descrição', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Link de afiliado manual');
  await page.getByLabel('Link de afiliado manual').fill('https://www.pichau.com.br/afiliado-teste');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect
    .poll(() =>
      patches.some((patch) => patch.affiliate_url === 'https://www.pichau.com.br/afiliado-teste'),
    )
    .toBe(true);
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  await page.getByLabel('Loja', { exact: true }).selectOption('amazon');
  await page.getByLabel('Desconto mínimo observado (%)').fill('15');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect.poll(() => lastQuery).toContain('store=amazon');
  expect(lastQuery).toContain('min_discount=15');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
