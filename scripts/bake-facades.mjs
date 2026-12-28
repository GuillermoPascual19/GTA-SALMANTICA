// Hornea las fachadas fotográficas en un atlas: `npm run data:facades`.
//
// Entrada: assets-src/facades/manifest.json, una entrada por foto (ver README, «Fachadas
// fotográficas»). Cada foto se coloca por posición, no por edificio: a y b son los extremos del
// muro, izquierdo y derecho vistos desde la calle, en metros locales [x, z] o en {lat, lon}.
// Los originales se descargan de `url` (solo hosts de la lista) a assets-src/facades/cache/,
// que no se versiona; también vale una foto propia en assets-src/facades/<file>.
//
// Salida (se versiona y la web la sirve tal cual): public/facades/color.webp, normal.webp y
// manifest.json con la posición, el rectángulo en el atlas y la atribución de cada foto.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { project } from './config.mjs';
import { rectify, relief } from './facade-image.mjs';

const SRC = 'assets-src/facades', CACHE = `${SRC}/cache`, OUT = 'public/facades';
const PPM = 24; // píxeles por metro de fachada
const LIMIT = 2048; // lado máximo del atlas
const PAD = 8; // margen replicado para que los mipmaps no mezclen fotos vecinas
const HOSTS = new Set(['upload.wikimedia.org']);
const FILE = /^[\w.-]+\.(jpe?g|png|webp)$/i;

/** [x, z] en metros locales, o {lat, lon} proyectado igual que los datos de la ciudad. */
export function toLocal(p) {
  if (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) return p;
  if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) return project(p.lat, p.lon);
  throw Error(`posición no válida: ${JSON.stringify(p)}`);
}

/** Valida una entrada del manifiesto y calcula su tamaño en el atlas. */
export function parseEntry(e, i, ppm = PPM) {
  const where = `entrada ${i} (${e?.name ?? 'sin nombre'})`;
  if (!e || typeof e !== 'object') throw Error(`${where}: no es un objeto`);
  for (const k of ['name', 'file', 'source', 'license'])
    if (typeof e[k] !== 'string' || !e[k].trim()) throw Error(`${where}: falta «${k}»`);
  if (!FILE.test(e.file)) throw Error(`${where}: «file» debe ser un nombre simple .jpg, .png o .webp`);
  if (e.url !== undefined) {
    const u = new URL(e.url);
    if (u.protocol !== 'https:' || !HOSTS.has(u.hostname)) throw Error(`${where}: url fuera de ${[...HOSTS].join(', ')}`);
  }
  let a, b;
  try { a = toLocal(e.a); b = toLocal(e.b); } catch (err) { throw Error(`${where}: ${err.message}`); }
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(width >= 1)) throw Error(`${where}: a y b deben estar al menos a 1 m`);
  if (!(Number.isFinite(e.height) && e.height >= 1 && e.height <= 120)) throw Error(`${where}: «height» entre 1 y 120 m`);
  const base = e.base ?? 0;
  if (!(Number.isFinite(base) && base >= 0 && base <= 60)) throw Error(`${where}: «base» entre 0 y 60 m`);
  // Resolución por foto: más para un monumento que se mira de cerca, menos para una calle.
  if (e.ppm !== undefined && !(Number.isInteger(e.ppm) && e.ppm >= 8 && e.ppm <= 64)) throw Error(`${where}: «ppm» entero entre 8 y 64`);
  if (e.ppm) ppm = e.ppm;
  const w = Math.round(ppm * width), h = Math.round(ppm * e.height);
  if (Math.max(w, h) + 2 * PAD > LIMIT) throw Error(`${where}: no cabe en el atlas (${w}×${h} px)`);
  return { ...e, a, b, base, w, h };
}

/** Estantes por altura decreciente: coloca cada trabajo (x, y) y devuelve el tamaño del atlas. */
export function pack(jobs, limit = LIMIT, pad = PAD) {
  let x = 0, y = 0, row = 0, width = 0;
  for (const job of [...jobs].sort((p, q) => q.h - p.h)) {
    const w = job.w + 2 * pad, h = job.h + 2 * pad;
    if (x + w > limit) { y += row; x = row = 0; }
    if (y + h > limit) throw Error('atlas lleno: reduce la selección o la resolución');
    Object.assign(job, { x, y });
    x += w;
    width = Math.max(width, x);
    row = Math.max(row, h);
  }
  return { width, height: y + row };
}

async function original(e) {
  const local = `${SRC}/${e.file}`;
  if (existsSync(local)) return local;
  if (!e.url) throw Error(`falta ${local} y la entrada no tiene url`);
  const cached = `${CACHE}/${e.file}`;
  if (!existsSync(cached)) {
    mkdirSync(CACHE, { recursive: true });
    const res = await fetch(e.url, { headers: { 'user-agent': 'salmantica-facades/1.0' } });
    if (!res.ok) throw Error(`${e.url}: HTTP ${res.status}`);
    if (!HOSTS.has(new URL(res.url).hostname)) throw Error(`${e.url}: redirige fuera de los hosts permitidos`);
    writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
  }
  return cached;
}

export async function bake(list, output = OUT, resolvePhoto = original) {
  if (!Array.isArray(list)) throw Error('el manifiesto debe ser una lista');
  const jobs = list.map((e, i) => parseEntry(e, i));
  mkdirSync(output, { recursive: true });
  if (!jobs.length) {
    for (const f of ['color.webp', 'normal.webp']) rmSync(`${output}/${f}`, { force: true });
    writeFileSync(`${output}/manifest.json`, '[]\n');
    console.log('Sin fotos: atlas vacío');
    return;
  }
  const { width, height } = pack(jobs);
  const color = Buffer.alloc(width * height * 3), normals = Buffer.alloc(color.length);
  const out = [];
  // Varios tramos pueden compartir una misma lámina de recortes rectificados.
  let lastPath, decoded;
  for (const job of jobs) {
    const path = await resolvePhoto(job);
    if (!decoded || path !== lastPath) {
      decoded = await sharp(path).autoOrient().toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
      lastPath = path;
    }
    const { data, info } = decoded;
    const { w, h, x, y } = job;
    const rgb = rectify({ data, width: info.width, height: info.height }, job.corners, w, h);
    const { normal } = relief(rgb, w, h);
    for (let j = -PAD; j < h + PAD; j++) for (let i = -PAD; i < w + PAD; i++) {
      const src = 3 * (Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i)));
      const dst = 3 * ((y + PAD + j) * width + x + PAD + i);
      rgb.copy(color, dst, src, src + 3);
      normal.copy(normals, dst, src, src + 3);
    }
    const uv = [(x + PAD + 0.5) / width, 1 - (y + PAD + h - 0.5) / height, (x + PAD + w - 0.5) / width, 1 - (y + PAD + 0.5) / height];
    out.push({ name: job.name, a: job.a, b: job.b, base: job.base, height: job.height, uv,
      barrier: job.barrier, balconies: job.balconies, source: job.source, license: job.license, originals: job.originals, method: job.method });
  }
  const raw = { width, height, channels: 3 };
  await sharp(color, { raw }).webp({ quality: 85 }).toFile(`${output}/color.webp`);
  await sharp(normals, { raw }).webp({ lossless: true }).toFile(`${output}/normal.webp`);
  writeFileSync(`${output}/manifest.json`, JSON.stringify(out, null, 1) + '\n');
  const bytes = ['manifest.json', 'color.webp', 'normal.webp'].reduce((s, f) => s + statSync(`${output}/${f}`).size, 0);
  console.log(`${out.length} fotos, atlas ${width}×${height}, ${(bytes / 1024).toFixed(0)} KB`);
}

/**
 * Láminas del atlas: cada JSON de assets-src/facades que sea una lista de fotos. manifest.json va
 * a public/facades/ y el resto a public/facades/<nombre>/. Los JSON que son objetos (cámaras de
 * project-facades) no son láminas. Una lámina con nombre raro se rechaza: la web la cargaría por ruta.
 */
export function pageNames(files, read) {
  return files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
    .filter((name) => Array.isArray(read(name)))
    .map((name) => {
      if (name !== 'manifest' && !/^[a-z0-9-]+$/.test(name)) throw Error(`lámina con nombre no válido: ${name}`);
      return name === 'manifest' ? '' : name;
    })
    .sort();
}

/** Índice que la web lee para saber qué láminas cargar: solo las que tienen fotos. */
export function pageIndex(pages, count) {
  return pages.filter((p) => count(p) > 0).map((p) => (p ? `facades/${p}/` : 'facades/'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (name) => JSON.parse(readFileSync(`${SRC}/${name}.json`, 'utf8'));
  const pages = pageNames(readdirSync(SRC), read);
  for (const page of pages) await bake(read(page || 'manifest'), page ? `${OUT}/${page}` : OUT);
  const count = (p) => JSON.parse(readFileSync(`${p ? `${OUT}/${p}` : OUT}/manifest.json`, 'utf8')).length;
  writeFileSync(`${OUT}/pages.json`, JSON.stringify(pageIndex(pages, count)) + '\n');
}
