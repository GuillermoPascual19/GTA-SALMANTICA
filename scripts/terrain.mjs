// Relieve de la zona: descarga el MDT de 5 m del IGN (WCS) y lo remuestrea a una rejilla
// en metros locales, con alturas relativas a la Plaza Mayor.
// Fuente: MDT05 © Instituto Geográfico Nacional, licencia compatible con CC BY 4.0 (scne.es).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fromArrayBuffer } from 'geotiff';
import { CENTER, HALF_SIZE_M, project, RAW_FILE } from './config.mjs';
import { cutBarriers, readBarriers, sidewalksOf } from './barriers.mjs';
import { clearOfWays, cliffPatches, flightsThrough, holdingWalls, levelFlights } from './terrain-cliffs.mjs';
import { centroid } from './rings.mjs';
import { downloadTiff, exists, retry, writeAtomic } from './http.mjs';

// MDT de 5 m del IGN (LiDAR) por su servicio WCS.
const TERRAIN_WCS =
  'https://servicios.idee.es/wcs-inspire/mdt?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=Elevacion4258_5&FORMAT=image/tiff';
const TERRAIN_RAW_FILE = 'data/raw/mdt05.tif';
const TERRAIN_OUT_FILE = 'public/city/terrain.json';
/** Margen del relieve fuera de la zona jugable (el suelo de alrededor también sube y baja). */
const TERRAIN_MARGIN_M = 400;
const TERRAIN_STEP_M = 8;
/** Hasta dónde desde la Plaza Mayor se separan los dos lados de un muro de contención: el casco y la ribera. */
const TERRACE_RADIUS_M = 850;
// Misma proyección local que project() en config.mjs
const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);

const force = process.argv.includes('--force');
const R = HALF_SIZE_M + TERRAIN_MARGIN_M; // semilado de la rejilla en metros
const pad = 60; // metros extra en la descarga para interpolar en los bordes
const south = CENTER.lat - (R + pad) / M_PER_DEG_LAT, north = CENTER.lat + (R + pad) / M_PER_DEG_LAT;
const west = CENTER.lon - (R + pad) / M_PER_DEG_LON, east = CENTER.lon + (R + pad) / M_PER_DEG_LON;

if (force || !(await exists(TERRAIN_RAW_FILE))) {
  const url = `${TERRAIN_WCS}&SUBSET=Lat(${south.toFixed(5)},${north.toFixed(5)})&SUBSET=Long(${west.toFixed(5)},${east.toFixed(5)})`;
  console.log('Descargando el MDT05 del IGN...');
  try {
    await writeAtomic(TERRAIN_RAW_FILE, await retry(() => downloadTiff(url)));
  } catch {
    console.error('No se pudo descargar el MDT del IGN.');
    process.exit(1);
  }
}

// ---------- lectura del ráster ----------
const file = await readFile(TERRAIN_RAW_FILE);
const tiff = await fromArrayBuffer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const img = await tiff.getImage();
const W = img.getWidth(), H = img.getHeight();
const [x0, , , y1] = img.getBoundingBox(); // lon oeste, lat norte
const [dx, dy] = img.getResolution(); // dy < 0
const noData = img.getGDALNoData();
const raw = (await img.readRasters({ interleave: true })).map((v) => (v === noData || v < -100 ? NaN : v));

// El WCS da metros enteros: dos pasadas de media 3×3 quitan el escalonado sin perder la forma.
function blur(src) {
  const out = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let s = 0, n = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b;
      if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
      const v = src[jj * W + ii];
      if (Number.isFinite(v)) { s += v; n++; }
    }
    out[j * W + i] = n ? s / n : NaN;
  }
  return out;
}
const dem = blur(blur(raw));

/** Altura bilineal en lat/lon. */
function sample(lat, lon) {
  const fx = Math.min(W - 1.001, Math.max(0, (lon - x0) / dx - 0.5));
  const fy = Math.min(H - 1.001, Math.max(0, (lat - y1) / dy - 0.5));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  const a = dem[j * W + i], b = dem[j * W + i + 1], c = dem[(j + 1) * W + i], d = dem[(j + 1) * W + i + 1];
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

// ---------- rejilla local ----------
// x hacia el este, z hacia el sur, igual que project() en config.mjs
const n = Math.round((2 * R) / TERRAIN_STEP_M) + 1;
const toLatLon = (x, z) => [CENTER.lat - z / M_PER_DEG_LAT, CENTER.lon + x / M_PER_DEG_LON];
const base = sample(CENTER.lat, CENTER.lon);
if (!Number.isFinite(base)) {
  console.error('El MDT no cubre la Plaza Mayor.');
  process.exit(1);
}
const h = new Int16Array(n * n);
let min = Infinity, max = -Infinity, holes = 0;
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
  const [lat, lon] = toLatLon(-R + i * TERRAIN_STEP_M, -R + j * TERRAIN_STEP_M);
  let v = sample(lat, lon) - base;
  if (!Number.isFinite(v)) { v = 0; holes++; }
  h[j * n + i] = Math.round(v * 10); // decímetros
  min = Math.min(min, v); max = Math.max(max, v);
}

// ---------- cortados (murallas y taludes) ----------
/** Medidas originales del MDT a menos de r m: [x, z, altura relativa]. */
function pts(x, z, r) {
  const [lat, lon] = toLatLon(x, z), out = [];
  const ci = (lon - x0) / dx - 0.5, cj = (lat - y1) / dy - 0.5;
  const ri = r / (dx * M_PER_DEG_LON), rj = r / (-dy * M_PER_DEG_LAT);
  for (let j = Math.max(0, Math.ceil(cj - rj)); j <= Math.min(H - 1, cj + rj); j++) for (let i = Math.max(0, Math.ceil(ci - ri)); i <= Math.min(W - 1, ci + ri); i++) {
    const px = x + (i - ci) * dx * M_PER_DEG_LON, pz = z - (j - cj) * dy * M_PER_DEG_LAT;
    const v = raw[j * W + i];
    if (Number.isFinite(v) && Math.hypot(px - x, pz - z) <= r) out.push([px, pz, v - base]);
  }
  return out;
}
const osm = await readFile(RAW_FILE, 'utf8').then(JSON.parse, () => ({ elements: [] }));
const walls = osm.elements.filter((e) => e.geometry && (e.tags?.barrier === 'city_wall' || e.tags?.historic === 'citywalls')).flatMap((e) => {
  const p = e.geometry.map((g) => [(g.lon - CENTER.lon) * M_PER_DEG_LON, (CENTER.lat - g.lat) * M_PER_DEG_LAT]);
  return p.slice(1).map((q, i) => [...p[i], ...q]);
});
// Los muros de contención con desnivel hacen lo mismo, menos donde los cruza algo por lo que se sube
const passages = osm.elements.filter((e) => e.type === 'way' && e.geometry && e.tags?.highway && !e.tags.area)
  .map((e) => ({ p: e.geometry.flatMap((g) => project(g.lat, g.lon)), k: e.tags.highway, w: /^(footway|path|steps|cycleway)$/.test(e.tags.highway) ? 2.6 : 7, tu: e.tags.tunnel === 'yes', bridge: e.tags.bridge === 'yes' }));
const lines = cutBarriers({ ...readBarriers(osm.elements, project), roads: [...passages, ...sidewalksOf(osm.elements, project)], limit: HALF_SIZE_M });
const rolling = passages.filter((r) => !r.tu && !r.bridge && !/^(footway|path|steps)$/.test(r.k))
  .map((r) => ({ p: r.p, steep: r.k === 'pedestrian' ? 0.35 : 0.3 }));
// Lejos del casco basta con el muro: cada bancal son miles de triángulos
const terraced = lines.filter((l) => l.k === 'r' && Math.hypot(...centroid(l.p)) < TERRACE_RADIUS_M).map((l) => l.p);
const sustain = holdingWalls(terraced, pts, walls);
const stairs = flightsThrough(passages.filter((r) => r.k === 'steps' && !r.tu && !r.bridge), sustain, pts);
const holds = clearOfWays([...sustain, ...stairs.map((f) => f.close)], rolling, pts, walls);
const flights = levelFlights(stairs, holds, pts, walls);
const fine = cliffPatches({ holds, flights, h: Float32Array.from(h, (v) => v / 10), n, step: TERRAIN_STEP_M, o: -R, pts, walls, limit: HALF_SIZE_M });

const out = {
  meta: {
    attribution: 'Relieve: MDT05 © Instituto Geográfico Nacional (CC BY 4.0, scne.es)',
    baseElevation: Math.round(base * 10) / 10, // metros sobre el nivel del mar en la Plaza Mayor
  },
  origin: [-R, -R],
  step: TERRAIN_STEP_M,
  n,
  /** Int16 little-endian en base64, decímetros respecto a la Plaza Mayor, fila a fila (z creciente). */
  h: Buffer.from(h.buffer).toString('base64'),
  /** Celdas con un cortado: correcciones (centímetros) en (sub+1)² nodos por celda, que se suman a la rejilla. */
  fine: fine.map((f) => ({
    sub: f.sub,
    cells: Buffer.from(Int32Array.from(f.cells).buffer).toString('base64'),
    d: Buffer.from(Int16Array.from(f.d, (v) => Math.round(v * 100)).buffer).toString('base64'),
  })),
  /** Nodos junto a un muro de contención: índice (Int32) y peso (Uint8, 0-255) con el que su bancal manda sobre el alisado de las calles. */
  hold: {
    nodes: Buffer.from(Int32Array.from(fine.hold, (q) => q[0]).buffer).toString('base64'),
    w: Buffer.from(Uint8Array.from(fine.hold, (q) => Math.round(q[1] * 255))).toString('base64'),
  },
};
await mkdir(dirname(TERRAIN_OUT_FILE), { recursive: true });
const json = JSON.stringify(out);
await writeFile(TERRAIN_OUT_FILE, json);
console.log(
  `Generado ${TERRAIN_OUT_FILE} (${(json.length / 1e6).toFixed(2)} MB): ${n}×${n} puntos cada ${TERRAIN_STEP_M} m, ` +
    `Plaza Mayor a ${base.toFixed(1)} m, desnivel de ${min.toFixed(1)} a +${max.toFixed(1)} m${holes ? `, ${holes} huecos` : ''}, ${fine.map((f) => f.cells.length).join(' + ')} celdas con cortados, ${holds.length} tramos de muro de contención con desnivel, ${flights.length} escaleras`,
);
if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Relieve::Plaza Mayor ${base.toFixed(1)} m, de ${min.toFixed(1)} a +${max.toFixed(1)} m`);
