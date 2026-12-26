// Fotos de los monumentos con el visor de desarrollo (tools/visor.html), para revisar de un vistazo si se reconocen.
// Con --audit no hace fotos: busca piezas que invaden la calle, que se atraviesan o que flotan (tools/audit.ts).
// --cerca construye solo los alrededores de cada encuadre: gasta mucha menos memoria.
// Uso: node scripts/shots.mjs [filtro] [--out carpeta] [--cerca] [--vida] [--sinfotos] | --audit   Necesita public/city/ (npm run data).
// El filtro es texto y admite ^ (empieza por), $ (acaba en) y | (varias opciones): 'conchas|^foto-'.
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { SHOTS } from './shots.config.mjs';
import { shotFilter } from './shots-filter.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--out');
const out = at >= 0 ? args.splice(at, 2)[1] : 'test-results/shots';
const auditOnly = args.includes('--audit');
const nearby = args.includes('--cerca') && args.splice(args.indexOf('--cerca'), 1).length > 0;
// --vida: con tráfico, aparcados, gente y una persona donde mira la cámara
const alive = args.includes('--vida') && args.splice(args.indexOf('--vida'), 1).length > 0;
// --sinfotos: solo las fichas, para comparar con las fachadas fotográficas
const plain = args.includes('--sinfotos') && args.splice(args.indexOf('--sinfotos'), 1).length > 0;
const shots = auditOnly ? [] : Object.entries(SHOTS).filter(([name]) => shotFilter(args[0])(name));
if (!auditOnly && !shots.length) { console.error(`Ningún encuadre coincide con «${args[0]}». Están en scripts/shots.config.mjs.`); process.exit(1); }

const server = await createServer({ server: { port: 5199, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, ''); // si otro proceso ocupa el puerto, Vite coge el siguiente
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  // GL=gl-egl usa la gráfica del equipo (mucho más rápido); sin ella se dibuja por software
  args: [`--use-angle=${process.env.GL ?? 'swiftshader'}`, '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.on('pageerror', (e) => console.error('ERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
  const open = async (query = '') => {
    await page.goto(`${origin}/tools/visor.html?${query}${alive ? '&vida' : ''}${plain ? '&sinfotos' : ''}`);
    await page.waitForFunction(() => window.shot, null, { timeout: 180_000 });
  };
  if (!nearby) {
    await open();
    console.log(JSON.stringify(await page.evaluate(() => window.stats)));
  }
  if (auditOnly) {
    const r = await page.evaluate(() => window.audit());
    const line = (f) => `  (${f.x}, ${f.z}) a ${f.y} m, ${f.size}${f.ghost ? ' SIN COLISIÓN' : ''}  ${f.near}`;
    console.log(`Se salen de la huella: ${r.street.length} (${r.ghosts} sin colisión)`);
    console.log(r.street.slice(0, 60).map(line).join('\n'));
    console.log(`Flotan: ${r.floating.length}`);
    console.log(r.floating.map(line).join('\n'));
  } else await mkdir(out, { recursive: true });
  for (const [name, shot] of shots) {
    if (nearby) await open(`cerca=${shot.x},${shot.z},${Math.min(700, 230 + shot.dist * 1.5)}`);
    // el lienzo no conserva el fotograma: se dibuja y se copia en la misma tarea
    const url = await page.evaluate((s) => { window.shot(s); return document.querySelector('canvas').toDataURL('image/jpeg', 0.88); }, shot);
    await writeFile(`${out}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${out}/${name}.jpg`);
  }
} finally {
  await browser.close();
  await server.close();
}
