// Láminas de consulta para rellenar fichas: enseña juntas las fotos de fachada que sirve el Catastro (una por
// referencia) de N edificios seguidos. Son solo para mirar: van a test-results/, que no se versiona ni se publica.
// Uso: node scripts/fichas-lamina.mjs <desde> [cuántos=40] [columnas=10] [--calle nombre] [--todas] [--dudosas] [--reparto]
//   --reparto: edificios de toda la ciudad, los más alejados de lo ya revisado
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { FICHAS_FILE, INDEX_FILE } from './config.mjs';
import { spread, workOrder } from './fichas-orden.mjs';

const PHOTO = 'http://ovc.catastro.meh.es/OVCServWeb/OVCWcfLibres/OVCFotoFachada.svc/RecuperarFotoFachadaGet?ReferenciaCatastral=';
const args = process.argv.slice(2);
const at = args.indexOf('--calle');
const street = at >= 0 ? args.splice(at, 2)[1] : null;
const all = args.includes('--todas'), doubts = args.includes('--dudosas');
const [from = 0, count = 40, cols = 10] = args.filter((a) => !a.startsWith('--')).map(Number);
const done = await readFile(FICHAS_FILE, 'utf8').then(JSON.parse, () => ({}));
let list = workOrder(JSON.parse(await readFile(INDEX_FILE, 'utf8')));
if (street) list = list.filter((e) => new RegExp(street, 'i').test(e.calle ?? ''));
if (!all) list = list.filter((e) => (doubts ? done[e.ref] === '?' : !(e.ref in done)));
list = args.includes('--reparto') ? spread(JSON.parse(await readFile(INDEX_FILE, 'utf8')), done, count) : list.slice(from, from + count);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const html = `<style>body{margin:0;background:#222;color:#fff;font:14px sans-serif;display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:4px;width:1960px}
figure{margin:0;position:relative}img{width:100%;height:${Math.round((1960 / cols) * 1.33)}px;object-fit:contain;background:#444;display:block}
figcaption{padding:1px 4px;white-space:nowrap;overflow:hidden}</style>` + list.map((e, i) =>
  `<figure><img src="${PHOTO}${e.ref}"><figcaption><b>${i}</b> ${e.plantas}p ${Math.round(e.ancho)}m ${e.ano || ''} ${esc((e.calle ?? '').replace(/^(Calle|Avenida|Paseo|Plaza)( de(l| la| los| las)?)? /, ''))} ${esc(e.nombre ?? '')}</figcaption></figure>`).join('');
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1960, height: 800 } });
  await page.setContent(html, { waitUntil: 'load', timeout: 120_000 });
  await mkdir('test-results/fichas', { recursive: true });
  await page.screenshot({ path: 'test-results/fichas/lamina.jpg', type: 'jpeg', quality: 80, fullPage: true });
} finally { await browser.close(); }
// fichas-apuntar.mjs lee de aquí a qué edificio corresponde cada número
await writeFile('test-results/fichas/lamina.json', JSON.stringify(list.map((e) => e.ref)));
console.log(`${list.length} edificios en test-results/fichas/lamina.jpg (${[...new Set(list.map((e) => e.calle))].join(', ')})`);
