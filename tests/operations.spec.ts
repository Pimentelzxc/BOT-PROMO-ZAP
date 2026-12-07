import { test, expect, type Page } from '@playwright/test';
async function session(page: Page) {
  const body = Buffer.from(
    JSON.stringify({
      sub: '11111111-1111-4111-8111-111111111111',
      exp: 2208988800,
      role: 'authenticated',
    }),
  ).toString('base64url');
  await page.addInitScript(
    (value) => localStorage.setItem('sb-mockproject-auth-token', JSON.stringify(value)),
    {
      access_token: `e30.${body}.test`,
      refresh_token: 'fixture',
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
test('Diagnóstico sem configuração informa bloqueio real e não inventa latências', async ({
  page,
}, info) => {
  await page.goto('/#diagnostics');
  await expect(page.getByRole('heading', { name: 'Diagnóstico das integrações.' })).toBeVisible();
  await expect(page.getByText('Modo de teste · sem envio real', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Autorizar envio real', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Parada de emergência', exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Executar teste sem envio' })).toBeDisabled();
  await expect(page.locator('.operations-service').first()).toContainText('Não medido');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `artifacts/diagnostico-${info.project.name}.png`, fullPage: true });
});
test('V1 fixture: teste sem envio, autorização explícita e emergência revogam o modo real', async ({
  page,
}, info) => {
  await session(page);
  const posts: { path: string; body: any }[] = [];
  const monitor = {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Monitor exclusivo de teste',
    active: true,
    stores: ['amazon'],
  };
  const state: any = {
    available: true,
    live: false,
    local_stopped: false,
    control: { test_mode: true, automatic_enabled: false, emergency_stopped: false, revision: 1 },
    message: 'Fixture exclusiva de teste; nenhuma integração real.',
    target: { instance: 'instancia-fixture', channel: '123@newsletter' },
    services: [
      {
        key: 'amazon',
        name: 'Amazon',
        status: 'ready',
        automatic: true,
        detail: 'Contrato de teste validado.',
        response_ms: 125,
        last_execution: '2026-12-06T10:00:00Z',
      },
      {
        key: 'whatsapp',
        name: 'WhatsApp',
        status: 'ready',
        detail: 'Conexão de teste sem envio.',
        response_ms: 50,
        last_execution: '2026-12-06T10:00:00Z',
      },
      {
        key: 'supabase',
        name: 'Supabase',
        status: 'ready',
        detail: 'Banco de teste.',
        response_ms: 20,
        last_execution: '2026-12-06T10:00:00Z',
      },
    ],
    tests: [],
  };
  await page.route('**/api/radar/monitors?*', (route) =>
    route.fulfill({ json: { items: [monitor], total: 1 } }),
  );
  await page.route('**/api/operations/**', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'GET') return route.fulfill({ json: state });
    const body = route.request().postDataJSON();
    posts.push({ path: url.pathname, body });
    if (url.pathname.endsWith('/tests')) {
      state.control.revision++;
      state.tests = [
        {
          id: 'test-fixture',
          store_slug: 'amazon',
          status: 'passed',
          started_at: '2026-12-06T10:00:00Z',
          steps: [
            {
              key: 'send',
              label: 'Simulação do envio',
              status: 'passed',
              response_ms: 0,
              detail: 'Nenhuma chamada de envio. Fixture exclusiva do teste.',
            },
          ],
          preview: 'Mensagem exclusiva de teste sem envio.',
        },
      ];
    }
    if (url.pathname.endsWith('/authorize')) {
      state.live = true;
      state.control.automatic_enabled = true;
      state.control.test_mode = false;
      state.control.revision++;
    }
    if (url.pathname.endsWith('/emergency-stop')) {
      state.live = false;
      state.local_stopped = true;
      state.control.automatic_enabled = false;
      state.control.emergency_stopped = true;
      state.control.test_mode = true;
      state.control.revision++;
    }
    return route.fulfill({
      status: url.pathname.endsWith('/tests') ? 202 : 200,
      json: { message: 'Ação registrada exclusivamente no teste.' },
    });
  });
  await page.goto('/#diagnostics');
  await page.getByLabel('Monitor para o teste').selectOption(monitor.id);
  await page.getByRole('button', { name: 'Executar teste sem envio' }).click();
  await expect(page.getByText('Aprovado sem envio', { exact: true })).toBeVisible();
  expect(posts[0].body).toEqual({ monitor_id: monitor.id, store: 'amazon' });
  await page.getByRole('button', { name: 'Autorizar envio real', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('button', { name: 'Confirmar autorização de envio real' }),
  ).toBeDisabled();
  await dialog.getByLabel('Amazon', { exact: true }).check();
  await dialog.getByLabel('Revisei as integrações', { exact: false }).check();
  await dialog.getByLabel('Validei a conta', { exact: false }).check();
  await dialog.getByLabel('Autorizo publicações reais', { exact: false }).check();
  await dialog.getByRole('button', { name: 'Confirmar autorização de envio real' }).click();
  await expect(page.getByText('Envio real autorizado', { exact: true })).toBeVisible();
  expect(posts.at(-1)?.body.confirmed_live).toBe(true);
  await page.getByRole('button', { name: 'Parada de emergência', exact: true }).click();
  await expect(page.getByText('Parada de emergência ativa', { exact: true })).toBeVisible();
  expect(posts.at(-1)?.path).toBe('/api/operations/emergency-stop');
  await page.screenshot({
    path: `artifacts/diagnostico-controle-${info.project.name}.png`,
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
