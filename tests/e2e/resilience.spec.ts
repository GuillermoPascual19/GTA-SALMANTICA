import { expect as baseExpect, test } from '@playwright/test';

// Con la ciudad real y WebGL por software un fotograma puede tardar segundos (ver missions.spec.ts).
const expect = baseExpect.configure({ timeout: 45_000 });
test.use({ viewport: { width: 800, height: 450 } });

test('si fallan el Catastro y el relieve, se juega igual', async ({ page }) => {
  test.setTimeout(180_000);
  await page.route(/\/city\/(catastro|terrain)\.json$/, (r) => r.fulfill({ status: 503 }));
  await page.goto('/');
  await expect(page.locator('#hud')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#fatal')).toBeHidden();
  // un atajo del navegador no es una tecla del juego; la tecla sola sí
  await page.keyboard.press('Control+v');
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'walk');
  await page.keyboard.press('v');
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'aerial');
});

test('sin los datos de la ciudad se explica y se puede recargar', async ({ page }) => {
  test.setTimeout(180_000);
  await page.route(/\/city\/city\.json$/, (r) => r.abort());
  await page.goto('/');
  const fatal = page.getByRole('alertdialog');
  await expect(fatal).toContainText('Comprueba la conexión');
  if (process.env.FATAL_SHOT) await page.screenshot({ path: process.env.FATAL_SHOT });
  await page.unroute(/\/city\/city\.json$/);
  await fatal.getByRole('button', { name: 'Volver a cargar' }).click();
  await expect(page.locator('#hud')).toBeVisible({ timeout: 60_000 });
});
