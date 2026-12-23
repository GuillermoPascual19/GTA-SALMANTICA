// Fotos de los monumentos con el visor de desarrollo (tools/visor.html), para revisar de un vistazo si se reconocen.
// Con --audit no hace fotos: busca piezas que invaden la calle, que se atraviesan o que flotan (tools/audit.ts).
// Uso: node scripts/shots.mjs [filtro] [--out carpeta] | --audit   Necesita public/city/ (npm run data).
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { SHOTS } from './shots.config.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--out');
const out = at >= 0 ? args.splice(at, 2)[1] : 'test-results/shots';
const auditOnly = args.includes('--audit');
const filter = new RegExp(args[0] ?? '.', 'i');

const server = await createServer({ server: { port: 5199, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.on('pageerror', (e) => console.error('ERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
  await page.goto('http://127.0.0.1:5199/tools/visor.html');
  await page.waitForFunction(() => window.shot, null, { timeout: 180_000 });
  console.log(JSON.stringify(await page.evaluate(() => window.stats)));
  if (auditOnly) {
    const r = await page.evaluate(() => window.audit());
    const line = (f) => `  (${f.x}, ${f.z}) a ${f.y} m, ${f.size}${f.ghost ? ' SIN COLISIÓN' : ''}  ${f.near}`;
    console.log(`Se salen de la huella: ${r.street.length} (${r.ghosts} sin colisión)`);
    console.log(r.street.slice(0, 60).map(line).join('\n'));
    console.log(`Flotan: ${r.floating.length}`);
    console.log(r.floating.map(line).join('\n'));
  } else await mkdir(out, { recursive: true });
  for (const [name, shot] of Object.entries(SHOTS)) {
    if (auditOnly || !filter.test(name)) continue;
    // el lienzo no conserva el fotograma: se dibuja y se copia en la misma tarea
    const url = await page.evaluate((s) => { window.shot(s); return document.querySelector('canvas').toDataURL('image/jpeg', 0.88); }, shot);
    await writeFile(`${out}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${out}/${name}.jpg`);
  }
} finally {
  await browser.close();
  await server.close();
}
