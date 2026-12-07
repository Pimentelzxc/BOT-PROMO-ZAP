import { test, expect } from '@playwright/test';
test('recarregar configuração libera o login após o Supabase ser configurado', async ({ page }) => {
  let ready = false;
  await page.route('https://mockproject.supabase.co/**', (route) => route.abort());
  await page.route('**/api/config', (route) =>
    route.fulfill({
      json: {
        configured: ready,
        supabaseUrl: ready ? 'https://mockproject.supabase.co' : '',
        supabaseAnonKey: ready ? 'sb_publishable_EXCLUSIVA_DE_TESTE' : '',
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Configure sua central' }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('202612060004_v1_operations.sql');
  ready = true;
  await page.getByRole('button', { name: 'Verificar configuração', exact: true }).click();
  await expect(page.getByText('Vamos preparar sua central?')).not.toBeVisible();
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Bem-vindo de volta' }),
  ).toBeVisible();
  await expect(page.getByLabel('E-mail', { exact: true })).toBeVisible();
});
