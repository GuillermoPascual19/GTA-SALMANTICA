// Comprobaciones de public/city/city.json antes de compilar y publicar.
// Falla (código 1) si los datos están rotos; avisa si falta algún lugar clave.
// Uso: node scripts/check-city.mjs [ruta] [--min-roads=N] [--min-buildings=N]
//      (por defecto public/city/city.json y los mínimos de LIMITS)
// Si junto a city.json hay un catastro.json, sus edificios también cuentan y se validan:
// build-city deja en city.json solo los edificios de OSM que el Catastro no cubre.
import { KINDS, parseRotulo } from '../src/build/rotulo.ts';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUT_FILE } from './config.mjs';

/** Mínimos prudentes para la zona de la fase 1 (2,2 × 2,2 km del centro). */
export const LIMITS = {
  minRoads: 300,
  minBuildings: 1000,
  maxBytes: 50e6,
  // OSM no se recorta al bbox: el polígono del Tormes llega a unos 27 km del centro.
  // Este límite solo caza proyecciones rotas (lat/lon cruzadas dan miles de km).
  maxCoord: 200_000,
};

/** Lugares a los que llevan los atajos 1-4 del juego. */
export const KEY_PLACES = [/plaza mayor/i, /catedral/i, /calixto/i, /puente romano/i];

const ONEWAY = new Set([0, 1, -1]);

/**
 * Valida la estructura y la coherencia de una ciudad generada.
 * @param {any} [catastro] contenido de catastro.json, si existe (edificios que sustituyen a los de OSM)
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validateCity(city, limits = LIMITS, catastro = null) {
  const errors = [];
  const warnings = [];
  const err = (m) => { if (errors.length < 50) errors.push(m); };

  const flatOk = (p, minPts, where) => {
    if (!Array.isArray(p) || p.length % 2 !== 0 || p.length < minPts * 2) {
      err(`${where}: lista de coordenadas inválida (${Array.isArray(p) ? p.length : typeof p} valores)`);
      return;
    }
    for (const v of p) {
      if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limits.maxCoord) {
        err(`${where}: coordenada fuera de rango (${v})`);
        return;
      }
    }
  };
  const polyOk = (poly, where) => {
    flatOk(poly?.r, 3, where);
    if (!Array.isArray(poly?.holes)) err(`${where}: falta holes`);
    else poly.holes.forEach((h, i) => flatOk(h, 3, `${where}.holes[${i}]`));
  };

  if (!city || typeof city !== 'object') return { errors: ['city.json no es un objeto'], warnings };

  const meta = city.meta ?? {};
  if (typeof meta.name !== 'string' || !meta.name) err('meta.name vacío');
  if (!Number.isFinite(meta.center?.lat) || !Number.isFinite(meta.center?.lon)) err('meta.center inválido');
  if (!(meta.halfSize > 0)) err('meta.halfSize inválido');
  if (!/openstreetmap/i.test(meta.attribution ?? '')) err('meta.attribution debe citar a OpenStreetMap (ODbL)');

  for (const key of ['roads', 'plazas', 'buildings', 'water', 'rivers', 'green', 'places', 'landmarks']) {
    if (!Array.isArray(city[key])) err(`falta la lista ${key}`);
  }
  const catBuildings = catastro ? catastro.buildings : [];
  if (catastro) {
    if (!Array.isArray(catastro.buildings)) err('catastro.json: falta la lista buildings');
    else if (!/catastro/i.test(catastro.meta?.attribution ?? '')) err('catastro.json: meta.attribution debe citar al Catastro');
  }
  if (errors.length) return { errors, warnings };

  const totalBuildings = city.buildings.length + catBuildings.length;
  if (city.roads.length < limits.minRoads) err(`solo ${city.roads.length} calles (mínimo ${limits.minRoads})`);
  if (totalBuildings < limits.minBuildings) err(`solo ${totalBuildings} edificios (mínimo ${limits.minBuildings})`);

  for (const key of ['signals', 'crossings', 'yields', 'humps']) (city[key] ?? []).forEach((q, i) => {
    const w = `${key}[${i}]`, dir = q.u ?? q.d;
    flatOk(q.p, 1, w);
    if (!Array.isArray(dir) || Math.abs(Math.hypot(...dir) - 1) > 0.05) err(`${w}: dirección no unitaria`);
    if (!(q.w > 0 && q.w <= 40)) err(`${w}: ancho ${q.w}`);
    if (key === 'humps' && !['paso', 'lomo', 'baden', 'bandas'].includes(q.k)) err(`${w}: tipo ${q.k}`);
    if (key === 'signals' && !(Number.isInteger(q.g) && q.g >= 0 && (q.f === 0 || q.f === 1))) err(`${w}: regulador o fase inválidos`);
  });

  city.roads.forEach((r, i) => {
    const w = `roads[${i}] (id ${r.id})`;
    if (typeof r.k !== 'string' || !r.k) err(`${w}: tipo vacío`);
    if (!(r.w > 0 && r.w <= 40)) err(`${w}: ancho ${r.w}`);
    if (r.ln !== undefined && !(Number.isInteger(r.ln) && r.ln > 0 && r.ln <= 8)) err(`${w}: carriles ${r.ln}`);
    if (r.pk !== undefined && ![1, 2, 3].includes(r.pk)) err(`${w}: aparcamiento ${r.pk}`);
    if (r.s !== undefined && !/^[laft]$/.test(r.s)) err(`${w}: pavimento ${r.s}`);
    if (!ONEWAY.has(r.o)) err(`${w}: sentido ${r.o}`);
    flatOk(r.p, 2, w);
    // altura del tablero medida con LiDAR (opcional): metros sobre la Plaza Mayor
    if (r.dk !== undefined && !(Array.isArray(r.dk) && r.dk.length >= 2 && r.dk.every((v) => Number.isFinite(v) && Math.abs(v) < 500))) {
      err(`${w}: altura de tablero (dk) inválida`);
    }
  });
  city.buildings.forEach((b, i) => {
    const w = `buildings[${i}]`;
    if (!(b.h > 0 && b.h <= 120)) err(`${w}: altura ${b.h}`);
    if (!(b.m >= 0 && b.m < b.h)) err(`${w}: altura mínima ${b.m} con altura ${b.h}`);
    polyOk(b, w);
  });
  catBuildings.forEach((b, i) => {
    const w = `catastro.buildings[${i}]`;
    if (!(b.h > 0 && b.h <= 120)) err(`${w}: altura ${b.h}`);
    if (b.y !== undefined && !(Number.isInteger(b.y) && b.y >= 1400 && b.y <= 2100)) err(`${w}: año ${b.y}`);
    if (b.u !== undefined && !/^[riosp]$/.test(b.u)) err(`${w}: uso ${b.u}`);
    // La web rellena los campos vacíos: holes es opcional en este fichero
    polyOk({ ...b, holes: b.holes ?? [] }, w);
  });
  if (city.trees !== undefined && city.trees?.length) flatOk(city.trees, 1, 'trees');
  (city.props ?? []).forEach((p, i) => flatOk(p.p, 1, `props[${i}]`));
  (city.cityWalls ?? []).forEach((c, i) => flatOk(c.p, 2, `cityWalls[${i}]`));
  (city.barriers ?? []).forEach((c, i) => {
    flatOk(c.p, 2, `barriers[${i}]`);
    if (!/^[rw]$/.test(c.k)) err(`barriers[${i}]: clase ${c.k}`);
    if (c.h !== undefined && !(c.h > 0 && c.h < 15)) err(`barriers[${i}]: altura ${c.h}`);
  });
  city.plazas.forEach((p, i) => polyOk(p, `plazas[${i}]`));
  city.water.forEach((p, i) => polyOk(p, `water[${i}]`));
  city.green.forEach((p, i) => polyOk(p, `green[${i}]`));
  city.rivers.forEach((r, i) => flatOk(r.p, 2, `rivers[${i}]`));
  for (const key of ['places', 'landmarks']) {
    city[key].forEach((n, i) => {
      if (typeof n.n !== 'string' || !n.n) err(`${key}[${i}]: sin nombre`);
      flatOk(n.p, 1, `${key}[${i}]`);
    });
  }

  const names = [
    ...city.roads.map((r) => r.n), ...city.plazas.map((p) => p.n), ...city.buildings.map((b) => b.n),
    ...city.green.map((g) => g.n), ...city.landmarks.map((l) => l.n),
  ].filter(Boolean);
  for (const re of KEY_PLACES) {
    if (!names.some((n) => re.test(n))) warnings.push(`no aparece ${re.source}: el atajo usará la posición aproximada`);
  }
  return { errors, warnings };
}

/**
 * Valida terrain.json (relieve). Devuelve una lista de errores.
 * @param {any} t
 */
export function validateTerrain(t) {
  const errors = [];
  if (!/instituto geogr/i.test(t?.meta?.attribution ?? '')) errors.push('terrain.json: meta.attribution debe citar al IGN');
  if (!(t?.n >= 2) || !(t?.step > 0) || !Array.isArray(t?.origin) || t.origin.length !== 2) {
    errors.push('terrain.json: faltan n, step u origin');
    return errors;
  }
  const bytes = Buffer.from(t.h ?? '', 'base64');
  if (bytes.length !== t.n * t.n * 2) {
    errors.push(`terrain.json: ${bytes.length} bytes de alturas, se esperaban ${t.n * t.n * 2}`);
    return errors;
  }
  for (const f of t.fine ?? []) {
    const cells = Buffer.from(f.cells ?? '', 'base64').length / 4, d = Buffer.from(f.d ?? '', 'base64').length / 2;
    if (!(f.sub > 1) || d !== cells * (f.sub + 1) ** 2) errors.push(`terrain.json: cortados incompletos (${cells} celdas, ${d} alturas)`);
  }
  const h = new Int16Array(bytes.buffer, bytes.byteOffset, t.n * t.n);
  let min = Infinity, max = -Infinity;
  for (const v of h) { min = Math.min(min, v); max = Math.max(max, v); }
  // Salamanca: unas decenas de metros de desnivel. Más de 300 m es un dato roto.
  if (max - min > 3000) errors.push(`terrain.json: desnivel de ${((max - min) / 10).toFixed(0)} m, imposible en la zona`);
  const [x0, z0] = t.origin;
  if (x0 > 0 || z0 > 0 || x0 + (t.n - 1) * t.step < 0 || z0 + (t.n - 1) * t.step < 0) errors.push('terrain.json: la rejilla no cubre la Plaza Mayor');
  return errors;
}

/** Valida locales.json (negocios). Devuelve una lista de errores. */
export function validateLocales(t) {
  const errors = [];
  if (!/openstreetmap/i.test(t?.meta?.attribution ?? '')) errors.push('locales.json: meta.attribution debe citar a OpenStreetMap');
  if (!Array.isArray(t?.items)) return [...errors, 'locales.json: falta la lista items'];
  for (const l of t.items) {
    try {
      if (!l.n || !KINDS.includes(l.k) || !Number.isFinite(l.x) || !Number.isFinite(l.z)) throw new Error('faltan nombre, clase o posición');
      if (l.s) parseRotulo(l.s);
    } catch (e) { errors.push(`locales.json: ${l.id}: ${e.message}`); }
  }
  return errors;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const file = args.find((a) => !a.startsWith('--')) ?? OUT_FILE;
  const limits = {
    ...LIMITS,
    minRoads: Number(opt('min-roads') ?? LIMITS.minRoads),
    minBuildings: Number(opt('min-buildings') ?? LIMITS.minBuildings),
  };
  const text = await readFile(file, 'utf8');
  const catFile = join(dirname(file), 'catastro.json');
  const catText = await readFile(catFile, 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  const { errors, warnings } = validateCity(JSON.parse(text), limits, catText ? JSON.parse(catText) : null);
  const terText = await readFile(join(dirname(file), 'terrain.json'), 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  if (terText) errors.push(...validateTerrain(JSON.parse(terText)));
  else warnings.push('no hay terrain.json: la ciudad saldrá plana');
  const locText = await readFile(join(dirname(file), 'locales.json'), 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  if (locText) errors.push(...validateLocales(JSON.parse(locText)));
  else if (catText) warnings.push('no hay locales.json: los comercios saldrán sin nombre');
  if (text.length > LIMITS.maxBytes) errors.push(`${file} ocupa ${(text.length / 1e6).toFixed(1)} MB (máximo ${LIMITS.maxBytes / 1e6} MB)`);
  // Formato de anotaciones de GitHub Actions; en local se lee igual de bien.
  for (const w of warnings) console.log(`::warning title=Datos de la ciudad::${w}`);
  for (const e of errors) console.log(`::error title=Datos de la ciudad::${e}`);
  if (errors.length) {
    console.log(`${file}: ${errors.length} error(es).`);
    process.exit(1);
  }
  console.log(`${file}: correcto (${warnings.length} aviso(s)).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
