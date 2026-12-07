import { test, expect } from '@playwright/test';
test('PWA instala o shell, oferece ícones válidos e não armazena APIs', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const size of [192, 512]) {
    const dimensions = await page.evaluate(async (size) => {
      const image = new Image();
      image.src = `/icon-${size}.png`;
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    }, size);
    expect(dimensions).toEqual({ width: size, height: size });
  }
  const cachedUrls = await page.evaluate(async () => {
    const names = await caches.keys();
    return (
      await Promise.all(
        names.map(async (name) => (await (await caches.open(name)).keys()).map((key) => key.url)),
      )
    ).flat();
  });
  expect(cachedUrls.length).toBeGreaterThan(5);
  expect(cachedUrls.some((url) => /\/api\/|\/r\//.test(url))).toBe(false);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Visão geral.' })).toBeVisible();
  await expect(page.locator('.stat-card > strong').first()).toHaveText('—');
  await context.setOffline(false);
});
