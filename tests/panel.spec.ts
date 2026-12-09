import { test, expect } from '@playwright/test';

// Este conjunto valida a instalação real ainda sem Supabase. Não fabrica dados de produção.
test('painel informa configuração pendente sem métricas fictícias', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Visão geral.' })).toBeVisible();
  await expect(page.getByText('Vamos preparar sua central?')).toBeVisible();
  await expect(page.locator('.stat-card > strong').first()).toHaveText('—');
  await expect(
    page.getByText('Conecte sua conta para acompanhar publicações reais.'),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: `artifacts/dashboard-${testInfo.project.name}.png`,
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
test('rascunho reage ao produto e não permite salvar sem autenticação', async ({ page }) => {
  await page.goto('/#new');
  await page.getByRole('textbox', { name: 'Título da oferta' }).fill('Controle para videogame');
  await page.getByRole('spinbutton', { name: 'Preço atual' }).fill('199.90');
  await page.getByRole('textbox', { name: 'Cupom de desconto' }).fill('VORKA10');
  await expect(page.locator('.message-bubble')).toContainText('Controle para videogame');
  await expect(page.locator('.message-bubble')).toContainText('199,90');
  await expect(page.locator('.message-bubble')).toContainText('Cupom: VORKA10');
  await expect(page.getByRole('button', { name: 'Salvar e enviar para aprovação' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
test('menu agrupa as páginas por tarefa e mantém os atalhos da visão geral', async ({ page, isMobile }) => {
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Abrir menu' });
  if (isMobile) await menu.click();
  const navigation = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(navigation.getByRole('group', { name: 'Publicação', exact: true }).getByRole('link', { name: 'Fila de publicações' })).toBeVisible();
  await expect(navigation.getByRole('group', { name: 'Pesquisa' }).getByRole('link', { name: 'Radar de Preços' })).toBeVisible();
  await navigation.getByRole('group', { name: 'Integrações e ajustes' }).getByRole('link', { name: 'WhatsApp' }).click();
  await expect(page).toHaveURL(/#whatsapp$/);
  if (isMobile) await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/');
  await page.locator('.dashboard-shortcuts').getByRole('link', { name: /Fila de publicações/ }).click();
  await expect(page).toHaveURL(/#queue$/);
});
test('guia abre e explica os passos de conexão', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Configurar agora' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('ADMIN_EMAILS');
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
});
test('WhatsApp distingue publicação manual de integração conectada', async ({ page }) => {
  await page.goto('/#whatsapp');
  await expect(page.getByText('Modo manual disponível')).toBeVisible();
  await expect(page.getByText(/O canal ainda não foi validado para envio/)).toBeVisible();
  await page.getByRole('button', { name: 'Abrir fila de publicações' }).click();
  await expect(page.getByText('Seu espaço de trabalho começa aqui')).toBeVisible();
});
