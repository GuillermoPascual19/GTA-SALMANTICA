import { expect as baseExpect, test } from '@playwright/test';

// Con WebGL por software (CI, máquinas sin GPU) cada frame puede tardar segundos, y el HUD de misiones se
// actualiza en el bucle de render: las esperas por defecto (5 s) no bastan. Ventana más pequeña para ir más rápido.
const expect = baseExpect.configure({ timeout: 45_000 });
test.use({ viewport: { width: 800, height: 450 } });

test('las misiones se eligen, se juegan y las contrarreloj se pierden con atajos', async ({ page }) => {
  // varias misiones seguidas con WebGL por software: más margen que el smoke test
  test.setTimeout(420_000);
  const errors: string[] = [];
  // también a la salida del test: si falla un paso antes del final, el error de la página sale en el log del CI
  page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.stack ?? e.message); });
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) { errors.push(m.text()); console.log('[console]', m.text()); }
  });

  await page.goto('/');
  await expect(page.locator('#hud')).toBeVisible({ timeout: 60_000 });
  await page.locator('#game').focus();

  // M abre el menú con todas las misiones
  await page.keyboard.press('m');
  const menu = page.locator('#mission-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.mission-item')).toHaveCount(5);
  if (process.env.MISSION_SHOTS) await page.screenshot({ path: `${process.env.MISSION_SHOTS}/menu.png` });

  // una ruta sin tiempo: panel con objetivo, distancia y flecha
  await menu.getByRole('button', { name: /Salamanca imprescindible/ }).click();
  await expect(menu).toBeHidden();
  const panel = page.locator('#mission-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('#mission-title')).toHaveText('Salamanca imprescindible');
  // se empieza en la Plaza Mayor: la primera parada cuenta enseguida
  await expect(panel.locator('#mission-step')).toHaveText(/^[1-7] \/ 7$/);
  await expect(panel.locator('#mission-goal')).toContainText(/Ve a/);
  // una ruta sin tiempo sigue al pasar a la vista aérea
  await page.keyboard.press('v');
  await page.waitForTimeout(300);
  await expect(page.locator('#mission-banner')).not.toHaveClass(/lost/);
  if (process.env.MISSION_SHOTS) await page.screenshot({ path: `${process.env.MISSION_SHOTS}/ruta-aerea.png` });
  await page.keyboard.press('v');

  // una contrarreloj en coche: te lleva a la salida, en coche y con cuenta atrás
  await page.locator('#missions-btn').click();
  await menu.getByRole('button', { name: /La vuelta a la ronda/ }).click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'drive');
  await expect(panel.locator('#mission-time')).toHaveClass(/countdown/);
  await page.waitForTimeout(1200);
  if (process.env.MISSION_SHOTS) await page.screenshot({ path: `${process.env.MISSION_SHOTS}/contrarreloj.png` });
  // la vista aérea es un atajo: la misión se pierde
  await page.keyboard.press('v');
  await expect(page.locator('#mission-banner')).toHaveClass(/lost/);
  await expect(panel).toBeHidden();

  // la búsqueda muestra la pista
  await page.keyboard.press('v');
  await page.keyboard.press('m');
  await menu.getByRole('button', { name: /Rana, astronauta y diablo/ }).click();
  await expect(panel.locator('#mission-hint')).toBeVisible();
  await page.waitForTimeout(800);
  if (process.env.MISSION_SHOTS) await page.screenshot({ path: `${process.env.MISSION_SHOTS}/busqueda.png` });
  await panel.locator('#mission-quit').click();
  await expect(panel).toBeHidden();

  expect(errors).toEqual([]);
});
