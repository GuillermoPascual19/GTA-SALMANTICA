import { expect, test } from '@playwright/test';

test('la ciudad carga y se dibuja sin errores', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // Los 404 se comprueban abajo con su URL, que es más útil que el mensaje de consola.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
  page.on('response', (r) => {
    // El navegador pide /favicon.ico por su cuenta; no es un recurso de la web.
    if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`${r.status()} ${r.url()}`);
  });

  await page.goto('/');
  // El HUD solo aparece cuando la ciudad está montada y el primer frame listo.
  await expect(page.locator('#hud')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#loader.error')).toHaveCount(0);

  const canvas = page.locator('#game');
  const box = await canvas.boundingBox();
  expect(box?.width).toBeGreaterThan(100);
  expect(box?.height).toBeGreaterThan(100);

  // Tras unos frames, el lienzo no debe estar vacío (WebGL dibujó algo).
  await page.waitForTimeout(1500);
  const shot = await canvas.screenshot();
  await test.info().attach('ciudad.png', { body: shot, contentType: 'image/png' });
  if (process.env.SMOKE_SHOT) await canvas.screenshot({ path: process.env.SMOKE_SHOT });
  expect(shot.length).toBeGreaterThan(10_000);

  // La partida está en marcha: dinero, minimapa y ranas doradas.
  await expect(page.locator('#money')).toHaveText('0 €');
  await expect(page.locator('#minimap')).toBeVisible();
  await expect(page.locator('#frogs')).toHaveText(/^Ranas \d+ \/ \d+$/, { timeout: 20_000 });

  // El monopatín: se coge, se salta y el ollie abre un combo.
  await page.keyboard.press('t');
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'skate');
  await page.keyboard.down('Space');
  await page.waitForTimeout(600);
  await page.keyboard.up('Space');
  await expect(page.locator('#combo-names')).toContainText('Ollie');
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'skate');

  // Los atajos de teletransporte no rompen nada.
  for (const key of ['1', '2', '3', '4', 'v']) await page.keyboard.press(key);
  await page.waitForTimeout(500);

  expect(errors).toEqual([]);
});
