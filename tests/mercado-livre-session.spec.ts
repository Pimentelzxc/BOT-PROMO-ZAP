import { test, expect, type Page } from '@playwright/test';
const product = 'https://produto.mercadolivre.com.br/MLB-8642097530-produto-_JM';
const affiliate = 'https://meli.la/vorka_fixture';
async function session(page: Page) {
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'fixture@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-08T00:00:00Z' };
  const token = 'e30.' + Buffer.from(JSON.stringify({ sub: user.id, exp: 2208988800, role: 'authenticated' })).toString('base64url') + '.test';
  await page.addInitScript((value) => localStorage.setItem('sb-mockproject-auth-token', JSON.stringify(value)), { access_token: token, refresh_token: 'fixture-only', expires_at: 2208988800, expires_in: 3600, token_type: 'bearer', user });
  await page.route('https://mockproject.supabase.co/**', (route) => route.abort());
  await page.route('**/api/config', (route) => route.fulfill({ json: { configured: true, supabaseUrl: 'https://mockproject.supabase.co', supabaseAnonKey: 'sb_publishable_FIXTURE_ONLY' } }));
}
test('captura igual ao vídeo conecta sem API, testa link, preenche a oferta e desconecta', async ({ page }, info) => {
  await session(page);
  let state: any = { configured: false, status: 'not_configured', tag: '', detail: 'Sessão não configurada.' };
  const capture = `curl 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/linkbuilder/createLink' \\
 -b 'ssid=SESSION_FIXTURE_ONLY; _csrf=CSRF_FIXTURE_ONLY' \\
 --data-raw $'${JSON.stringify({ urls: [product], tag: 'vorka_fixture' })}'`;
  const changes: { path: string; body: any }[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    if (path === '/api/config') return route.fallback();
    if (path === '/api/affiliates') return route.fulfill({ json: [] });
    if (path === '/api/mercado-livre/session') {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON(); changes.push({ path, body });
        state = { configured: true, status: 'not_checked', tag: 'vorka_fixture', test_url: product, detail: 'Sessão salva. Gere um link para validar.' };
      } else if (request.method() === 'DELETE') state = { configured: false, status: 'not_configured', tag: '', detail: 'Sessão removida.' };
      return route.fulfill({ json: state });
    }
    if (path === '/api/mercado-livre/affiliate-link') {
      changes.push({ path, body: request.postDataJSON() });
      state = { ...state, status: 'ready', checked_at: new Date().toISOString(), detail: 'Link confirmado para sua etiqueta.' };
      return route.fulfill({ json: { affiliate_url: affiliate, original_url: product, tag: state.tag, verified: true } });
    }
    if (path === '/api/templates') return route.fulfill({ json: [] });
    if (path === '/api/settings') return route.fulfill({ json: { signature: 'VORKA PROMO' } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/#affiliates');
  await expect(page.getByRole('heading', { name: 'Mercado Livre por sessão' })).toBeVisible();
  await page.getByLabel('Sessão ou cURL do Mercado Livre').fill(capture);
  await expect(page.getByRole('button', { name: 'Salvar sessão', exact: true })).toBeDisabled();
  await page.getByLabel('Esta sessão é da minha conta', { exact: false }).check();
  await page.getByRole('button', { name: 'Salvar sessão', exact: true }).click();
  await expect(page.getByLabel('Sessão ou cURL do Mercado Livre')).toHaveValue('');
  expect(changes[0].body).toEqual({ cookies: capture, tag: '', authorized: true });
  await expect(page.getByLabel('Produto para testar a sessão')).toHaveValue(product);
  await expect(page.getByText('Aguardando teste', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Testar e gerar link', exact: true }).click();
  await expect(page.getByLabel('Link de afiliado gerado', { exact: true })).toHaveValue(affiliate);
  await expect(page.getByText('Link validado', { exact: true })).toBeVisible();
  await page.screenshot({ path: `artifacts/ml-sessao-${info.project.name}.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/#new');
  await page.getByLabel('Link original do produto', { exact: false }).fill(product);
  await page.getByRole('button', { name: 'Gerar link com minha sessão', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Link de afiliado', exact: false })).toHaveValue(affiliate);
  await expect(page.getByRole('checkbox', { name: 'Verifiquei o preço', exact: false })).not.toBeChecked();
  await page.goto('/#affiliates');
  await page.getByRole('button', { name: 'Desconectar sessão', exact: true }).click();
  await expect(page.getByText('Não conectada', { exact: true })).toBeVisible();
  expect(changes.every((change) => change.path.startsWith('/api/mercado-livre/'))).toBe(true);
});
