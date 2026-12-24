// Compara cada ficha con la realidad: la foto de fachada del Catastro al lado del edificio construido, visto desde la
// calle. Deja test-results/fichas/comparar.jpg (solo para mirar: no se versiona ni se publica).
// Uso: node scripts/fichas-comparar.mjs <desde> [cuántos=12] [--calle nombre] | --refs REF,REF…
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { FICHAS_FILE, INDEX_FILE } from './config.mjs';
import { onStreet, workOrder } from './fichas-orden.mjs';

const PHOTO = 'http://ovc.catastro.meh.es/OVCServWeb/OVCWcfLibres/OVCFotoFachada.svc/RecuperarFotoFachadaGet?ReferenciaCatastral=';
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const street = opt('--calle'), refs = opt('--refs')?.split(',');
const [from = 0, count = 12] = args.map(Number);
const fichas = JSON.parse(await readFile(FICHAS_FILE, 'utf8'));
let list = workOrder(JSON.parse(await readFile(INDEX_FILE, 'utf8')));
if (refs) list = list.filter((e) => refs.some((r) => e.ref.startsWith(r)));
else list = list.filter((e) => e.ref in fichas && (!street || onStreet(e, street))).slice(from, from + count);
if (!list.length) { console.error('No hay edificios que cumplan eso.'); process.exit(1); }

const W = 400, H = 480;
const server = await createServer({ server: { port: 5198, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, ''); // si otro proceso ocupa el puerto, Vite coge el siguiente
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: [`--use-angle=${process.env.GL ?? 'swiftshader'}`, '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  const cx = list.reduce((a, e) => a + e.x / list.length, 0), cz = list.reduce((a, e) => a + e.z / list.length, 0);
  const r = Math.max(...list.map((e) => Math.hypot(e.x - cx, e.z - cz))) + 120;
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.error('ERROR', e.message));
  await page.goto(`${origin}/tools/visor.html?cerca=${cx},${cz},${r}`);
  await page.waitForFunction(() => window.shot, null, { timeout: 60_000 });
  const cells = [];
  for (const e of list) {
    const url = await page.evaluate(([e]) => {
      window.front(e);
      return document.querySelector('canvas').toDataURL('image/jpeg', 0.85);
    }, [e]);
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    cells.push(`<figure><div><img src="${PHOTO}${e.ref}"><img src="${url}"></div><figcaption><b>${e.ref.slice(0, 7)}</b> ${esc(fichas[e.ref] ?? '(sin ficha)')} · ${e.plantas}p ${e.ancho}m</figcaption></figure>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 1960, height: 800 } });
  await sheet.setContent(`<style>body{margin:0;background:#222;color:#fff;font:15px sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;width:1960px}
figure{margin:0}div{display:flex;height:290px;background:#444}img{width:50%;height:290px;object-fit:contain}figcaption{white-space:nowrap;overflow:hidden}</style>${cells.join('')}`, { waitUntil: 'load', timeout: 120_000 });
  await mkdir('test-results/fichas', { recursive: true });
  await sheet.screenshot({ path: 'test-results/fichas/comparar.jpg', type: 'jpeg', quality: 85, fullPage: true });
} finally { await browser.close(); await server.close(); }
