// Revisión de los negocios de una calle, uno a uno: los numera según se recorre y da, para cada uno, un enlace a Street
// View que mira a su puerta desde el eje de la calle.
//   npm run locales -- Toro               lista (y deja la numeración para `locales:apuntar`)
//   npm run locales -- Toro --pendientes  solo los que no tienen nota en data/locales.json
//   npm run locales -- Toro --fotos       además, lámina de cómo salen en el juego (test-results/locales/lamina-1.jpg, -2…)
//   npm run locales -- --resumen          cuántos hay revisados por calle
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { OUT_FILE } from './config.mjs';
import { toLatLon } from './fichas-indice.mjs';
import { generate, readNotes } from './locales.mjs';

const args = process.argv.slice(2), flag = (f) => args.includes(f) && args.splice(args.indexOf(f), 1).length > 0;
const pending = flag('--pendientes'), photos = flag('--fotos'), summary = flag('--resumen');
const plain = (s) => (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const { roads } = JSON.parse(await readFile(OUT_FILE, 'utf8'));
const segs = roads.filter((r) => r.n && !r.tu).flatMap((r) => Array.from({ length: r.p.length / 2 - 1 }, (_, i) => ({ n: r.n, a: r.p.slice(i * 2, i * 2 + 4) })));

/** Punto del eje de calle más cercano; con dirección conocida, de esa calle. */
function axis(l) {
  let best = null;
  for (const s of segs) {
    const [ax, az, bx, bz] = s.a, dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((l.x - ax) * dx + (l.z - az) * dz) / (dx * dx + dz * dz || 1)));
    const x = ax + dx * t, z = az + dz * t, d = Math.hypot(l.x - x, l.z - z);
    const cost = d + (l.st && plain(l.st) !== plain(s.n) ? 25 : 0);
    if (d < 45 && (!best || cost < best.cost)) best = { cost, d, x, z, n: s.n };
  }
  return best;
}

const notes = await readNotes();
const all = (await generate()).map((l) => ({ ...l, at: axis(l) })).filter((l) => l.at);
if (summary) {
  const by = new Map();
  for (const l of all) { const c = by.get(l.at.n) ?? [0, 0]; c[0]++; if (notes[l.id]) c[1]++; by.set(l.at.n, c); }
  for (const [n, [t, r]] of [...by].sort((a, b) => b[1][0] - a[1][0]).slice(0, 60)) console.log(`${String(r).padStart(4)} / ${String(t).padEnd(4)} ${n}`);
  console.log(`Revisados ${all.filter((l) => notes[l.id]).length} de ${all.length}`);
  process.exit(0);
}
const want = plain(args[0]);
if (!want) { console.error('Falta la calle: npm run locales -- Toro'); process.exit(1); }
const list = all.filter((l) => plain(l.at.n).endsWith(want) && !(pending && notes[l.id]));
if (!list.length) { console.error(`No hay locales en «${args[0]}»`); process.exit(1); }
// se ordenan a lo largo de la dirección dominante de la calle
const cx = list.reduce((s, l) => s + l.at.x, 0) / list.length, cz = list.reduce((s, l) => s + l.at.z, 0) / list.length;
const [xx, xz, zz] = list.reduce(([a, b, c], { at }) => [a + (at.x - cx) ** 2, b + (at.x - cx) * (at.z - cz), c + (at.z - cz) ** 2], [0, 0, 0]);
const turn = Math.atan2(2 * xz, xx - zz) / 2, ux = Math.cos(turn), uz = Math.sin(turn);
list.sort((a, b) => a.at.x * ux + a.at.z * uz - b.at.x * ux - b.at.z * uz);
await mkdir('test-results/locales', { recursive: true });
await writeFile('test-results/locales/calle.json', JSON.stringify(list.map((l) => l.id)));
list.forEach((l, i) => {
  const rumbo = Math.round(((Math.atan2(l.x - l.at.x, -(l.z - l.at.z)) * 180) / Math.PI + 360) % 360), [lat, lon] = toLatLon(l.at.x, l.at.z);
  l.rumbo = rumbo;
  const side = -(l.at.x - l.x) * uz + (l.at.z - l.z) * ux > 0 ? 'A' : 'B';
  console.log(`${String(i).padStart(3)} ${side} ${notes[l.id] ? '✓' : '·'} ${l.n} [${l.k}] nº ${l.no ?? '?'} ${l.s ?? ''}\n        https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}&heading=${rumbo}&pitch=5&fov=80`);
});
if (photos) {
  const { sheet } = await import('./locales-lamina.mjs');
  await sheet(list);
}
