// Convierte el volcado de OSM en un fichero compacto que carga el navegador.
// Coordenadas en metros locales (x = este, z = sur) relativas a la Plaza Mayor.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  RAW_FILE, OUT_FILE, CENTER, HALF_SIZE_M, project, CATASTRO_PARTS_FILE, CATASTRO_OUT_FILE,
  MDS_RAW_FILE, MDT_UTM_RAW_FILE, TERRAIN_OUT_FILE, FICHAS_FILE, INDEX_FILE,
} from './config.mjs';
import { localToUtm, measureDeck, rasterSampler } from './bridge-heights.mjs';
import { buildIndex } from './fichas-indice.mjs';
import { estimate } from './fichas-orden.mjs';
import { applyPhotoFichas, readPhotoFichas } from './fichas-fotos.mjs';
import { measureHeight } from './building-heights.mjs';
import relief from '../data/relieve.json' with { type: 'json' };
import { cutBarriers, readBarriers, sidewalksOf } from './barriers.mjs';
import { trafficNodes } from './traffic.mjs';
import { fitWidths } from './widths.mjs';
import { bboxOf, centroid, pointInRing, ringArea } from './rings.mjs';

const raw = JSON.parse(await readFile(RAW_FILE, 'utf8'));
const els = raw.elements;

// ---------- utilidades geométricas ----------
const flat = (geom) => {
  const out = [];
  for (const g of geom) out.push(...project(g.lat, g.lon));
  return out;
};
const isClosed = (geom) =>
  geom.length > 3 && geom[0].lat === geom[geom.length - 1].lat && geom[0].lon === geom[geom.length - 1].lon;

/** Quita el último punto si repite el primero (los anillos se guardan abiertos). */
const openRing = (pts) =>
  pts.length >= 4 && pts[0] === pts[pts.length - 2] && pts[1] === pts[pts.length - 1] ? pts.slice(0, -2) : pts;

const inPlayArea = ([x, z], margin = 0) =>
  Math.abs(x) <= HALF_SIZE_M + margin && Math.abs(z) <= HALF_SIZE_M + margin;

/** Une las vías de una relación multipolígono en anillos cerrados. */
function assembleRings(members, role) {
  const segs = members
    .filter((m) => m.type === 'way' && (m.role || 'outer') === role && m.geometry?.length > 1)
    .map((m) => m.geometry.map((g) => [g.lat, g.lon]));
  const key = (p) => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const rings = [];
  while (segs.length) {
    let ring = segs.shift();
    let guard = 0;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 10_000) {
      const end = key(ring[ring.length - 1]);
      const idx = segs.findIndex((s) => key(s[0]) === end || key(s[s.length - 1]) === end);
      if (idx < 0) break; // anillo abierto: datos recortados por el bbox
      let s = segs.splice(idx, 1)[0];
      if (key(s[0]) !== end) s = s.slice().reverse();
      ring = ring.concat(s.slice(1));
    }
    if (ring.length >= 4) rings.push(openRing(flat(ring.map(([lat, lon]) => ({ lat, lon })))));
  }
  return rings;
}

/** Devuelve [{r, holes}] para una vía cerrada o un multipolígono. */
function polygonsOf(el) {
  if (el.type === 'way') {
    if (!el.geometry || !isClosed(el.geometry)) return [];
    return [{ r: openRing(flat(el.geometry)), holes: [] }];
  }
  if (el.type === 'relation' && el.members) {
    const outers = assembleRings(el.members, 'outer');
    const inners = assembleRings(el.members, 'inner');
    return outers.map((r) => ({
      r,
      holes: inners.filter((h) => pointInRing(h[0], h[1], r)),
    }));
  }
  return [];
}

const num = (v) => {
  if (v == null) return NaN;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
};

// ---------- calles ----------
const ROAD_WIDTH = {
  motorway: 16, trunk: 14, primary: 12, secondary: 11, tertiary: 9,
  motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 7, tertiary_link: 7,
  residential: 7.5, unclassified: 7, living_street: 6, service: 4.5,
  pedestrian: 7, footway: 2.6, path: 2.2, cycleway: 2.4, steps: 2.6, track: 3, bridleway: 2,
};
const MAIN_ROAD = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/;
const SKIP_HIGHWAY = new Set(['construction', 'proposed', 'platform', 'bus_stop', 'elevator', 'corridor', 'raceway']);

/** Pavimento real (surface de OSM): l = losa, a = adoquín, f = asfalto u hormigón, t = tierra. */
const pavingOf = (s) =>
  /^(paving_stones|concrete:plates|paved)/.test(s ?? '') ? 'l'
  : /^(sett|cobblestone|unhewn_cobblestone)/.test(s ?? '') ? 'a'
  : /^(asphalt|concrete|chipseal)/.test(s ?? '') ? 'f'
  : /^(compacted|gravel|fine_gravel|ground|dirt|earth|sand|unpaved|pebblestone)/.test(s ?? '') ? 't' : undefined;

/** Lados con aparcamiento en línea: 1 = derecha según el trazado, 2 = izquierda, 3 = los dos. */
const parkingOf = (t) => {
  const yes = (v) => v === 'lane' || v === 'street_side' || v === 'yes';
  const v = (yes(t['parking:both']) || yes(t['parking:right']) ? 1 : 0) | (yes(t['parking:both']) || yes(t['parking:left']) ? 2 : 0);
  return v ? { pk: v } : {};
};

const roads = [];
const tagged = new Set(); // vías con su ancho en OSM
const plazas = [];
for (const el of els) {
  const t = el.tags;
  if (!t?.highway || el.type !== 'way' || !el.geometry || SKIP_HIGHWAY.has(t.highway)) continue;
  if (t.area === 'yes' || t['area:highway']) {
    // Plazas peatonales (la Plaza Mayor es un área peatonal en OSM)
    for (const poly of polygonsOf(el)) plazas.push({ n: t.name ?? null, ...poly, s: pavingOf(t.surface) });
    continue;
  }
  const kind = ROAD_WIDTH[t.highway] ? t.highway : 'unclassified';
  let w = num(t.width);
  if (w > 1 && w < 40) tagged.add(el.id);
  else {
    const lanes = num(t.lanes);
    // con los carriles en OSM el ancho sale de ellos: las avenidas de dos calzadas son dos vías y no deben solaparse
    const parked = { 1: 1, 2: 1, 3: 2 }[parkingOf(t).pk] ?? 0;
    w = lanes > 0 && MAIN_ROAD.test(kind) ? Math.max(4, lanes * 3.4 + 0.6 + parked * 2.1)
      : lanes > 0 && ROAD_WIDTH[kind] >= 7 ? Math.max(ROAD_WIDTH[kind], lanes * 3.4) : ROAD_WIDTH[kind];
  }
  if (t.footway === 'sidewalk' || t.footway === 'crossing') continue; // las aceras se generan con la calzada
  roads.push({
    id: el.id,
    n: t.name ?? null,
    k: kind,
    w: Math.round(w * 10) / 10,
    o: t.oneway === 'yes' || /^(roundabout|circular)$/.test(t.junction ?? '') ? 1 : t.oneway === '-1' ? -1 : 0,
    ...(/^(roundabout|circular)$/.test(t.junction ?? '') ? { rb: 1 } : {}),
    b: t.bridge && t.bridge !== 'no' ? 1 : 0,
    tu: t.tunnel && t.tunnel !== 'no' ? 1 : 0,
    l: num(t.layer) || 0,
    s: pavingOf(t.surface),
    ...(num(t.lanes) > 0 ? { ln: Math.min(8, Math.round(num(t.lanes))) } : {}),
    ...(t['turn:lanes'] ? { tl: t['turn:lanes'] } : {}),
    ...parkingOf(t),
    ...(kind === 'steps' && (t.ramp === 'yes' || t.motorcar === 'designated' || t.motor_vehicle === 'yes') ? { rp: 1 } : {}),
    p: flat(el.geometry),
  });
}

// ---------- altura real de los puentes (LiDAR del IGN) ----------
// Solo con relieve: las alturas van referidas a la Plaza Mayor, como terrain.json.
const bridgeReport = [];
/** Altura de la superficie (tejados) sobre el terreno en un punto, o null sin LiDAR. */
let above = null;
try {
  const terrainMeta = JSON.parse(await readFile(TERRAIN_OUT_FILE, 'utf8')).meta;
  const [mdsU, mdtU] = await Promise.all([rasterSampler(MDS_RAW_FILE), rasterSampler(MDT_UTM_RAW_FILE)]);
  const mds = (x, z) => mdsU(...localToUtm(x, z));
  const mdt = (x, z) => mdtU(...localToUtm(x, z));
  above = (x, z) => mds(x, z) - mdt(x, z);
  for (const r of roads) {
    if (!r.b || r.tu) continue;
    const dk = measureDeck(r.p, r.w, mds, mdt, terrainMeta.baseElevation);
    if (dk) r.dk = dk;
    // lo más bajo bajo el puente (el agua, si cruza el río), para el informe
    let low = Infinity;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      for (let t = 0; t <= 1; t += 0.1) low = Math.min(low, mdt(r.p[i] + (r.p[i + 2] - r.p[i]) * t, r.p[i + 1] + (r.p[i + 3] - r.p[i + 1]) * t));
    }
    bridgeReport.push({ r, dk, low: low - terrainMeta.baseElevation });
  }
} catch (e) {
  console.log(`Sin LiDAR de superficie (${e.code ?? e.message}): puentes y edificios usarán una altura estimada.`);
}

// ---------- edificios ----------
const partEls = els.filter((e) => e.tags?.['building:part'] && e.tags['building:part'] !== 'no');
const buildingEls = els.filter((e) => e.tags?.building && e.tags.building !== 'no' && !e.tags['building:part']);

const DEFAULT_LEVELS = {
  cathedral: 9, church: 6, chapel: 4, university: 4, school: 3, public: 4, civic: 4,
  house: 3, detached: 2, garage: 1, garages: 1, shed: 1, roof: 1, kiosk: 1, service: 1, ruins: 1,
};

function heightOf(t, fallbackLevels) {
  let h = num(t.height);
  if (!(h > 0)) {
    const levels = num(t['building:levels']);
    const roofLevels = num(t['roof:levels']) || 0;
    if (levels > 0) h = (levels + roofLevels) * 3.3 + 1;
  }
  if (!(h > 0)) h = (DEFAULT_LEVELS[t.building] ?? fallbackLevels) * 3.3 + 1;
  let min = num(t.min_height);
  if (!(min > 0)) {
    const minLevel = num(t['building:min_level']);
    min = minLevel > 0 ? minLevel * 3.3 : 0;
  }
  if (t.building === 'roof' && !(min > 0)) min = Math.max(0, h - 1);
  return { h: Math.round(Math.min(h, 120) * 10) / 10, m: Math.round(min * 10) / 10 };
}

const HANDMADE_TYPES = /^(cathedral|church|chapel|monastery|convent|castle|tower)$/;
const hasMeasuredHeight = (t) => num(t.height) > 0 || num(t['building:levels']) > 0;

/** Material y cubierta de OSM ("Simple 3D Buildings"): solo los campos con valor. */
function lookOf(t, h) {
  const o = {};
  const shape = t['roof:shape'];
  if (shape) o.rs = shape;
  let rh = num(t['roof:height']);
  if (!(rh > 0)) rh = num(t['roof:levels']) * 2.5;
  if (rh > 0) o.rh = Math.round(Math.min(rh, h) * 10) / 10;
  if (t['roof:colour']) o.rc = t['roof:colour'];
  if (t['roof:material']) o.rm = t['roof:material'];
  if (t['roof:orientation'] === 'across') o.ra = 1;
  if (t['building:material']) o.mt = t['building:material'];
  return o;
}

const parts = [];
for (const el of partEls) {
  for (const poly of polygonsOf(el)) {
    if (!inPlayArea(centroid(poly.r), 50)) continue;
    const { h, m } = heightOf({ ...el.tags, building: el.tags['building:part'] }, 4);
    parts.push({
      ...poly, h, m, c: el.tags['building:colour'] ?? el.tags['colour'] ?? null, part: 1, ...lookOf(el.tags, h),
      // una parte sin medidas (solo dice que existe) no vale más que las plantas del Catastro
      handmade: hasMeasuredHeight(el.tags) || el.tags['building:min_level'] ? 1 : 0,
    });
  }
}
// Monumentos modelados a mano en OSM (con partes o altura medida): esos se quedan de OSM
// aunque haya datos del Catastro, porque el Catastro solo da plantas y no torres ni cúpulas.
const buildings = [];
for (const el of buildingEls) {
  for (const poly of polygonsOf(el)) {
    const c = centroid(poly.r);
    if (!inPlayArea(c, 50)) continue;
    // Regla de "Simple 3D Buildings": si el contorno tiene partes, se pintan las partes.
    const bb = bboxOf(poly.r);
    const own = parts.filter((p) => {
      const pc = centroid(p.r);
      return pc[0] >= bb[0] && pc[0] <= bb[2] && pc[1] >= bb[1] && pc[1] <= bb[3] && pointInRing(pc[0], pc[1], poly.r);
    });
    // las partes saben de qué edificio son: así una parte de la Catedral no se confunde con una de un bloque de pisos
    for (const p of own) {
      p.of ??= el.tags.name;
      p.t ??= el.tags.building === 'yes' ? undefined : el.tags.building;
    }
    // Si las partes solo son remates (las linternas de San Marcos), el cuerpo es el propio contorno hasta donde empiezan
    const onGround = own.filter((q) => !(q.m > 0)).reduce((a, q) => a + ringArea(q.r), 0);
    const raised = own.filter((q) => q.m > 0 && q.handmade).map((q) => q.m);
    if (HANDMADE_TYPES.test(el.tags.building) && raised.length && onGround < 0.4 * ringArea(poly.r)) {
      buildings.push({
        ...poly, h: Math.min(...raised), m: 0, c: el.tags['building:colour'] ?? null,
        n: el.tags.name ?? null, t: el.tags.building === 'yes' ? null : el.tags.building, rh: 0, handmade: 1, fixed: 1,
      });
      continue;
    }
    if (own.length) continue;
    const { h, m } = heightOf(el.tags, 4);
    buildings.push({
      ...poly, h, m,
      c: el.tags['building:colour'] ?? null,
      n: el.tags.name ?? null,
      t: el.tags.building === 'yes' ? null : el.tags.building,
      ...lookOf(el.tags, h),
      handmade: HANDMADE_TYPES.test(el.tags.building) && hasMeasuredHeight(el.tags) ? 1 : 0,
    });
  }
}
for (const p of parts) buildings.push(p);

// ---------- altura medida (LiDAR del IGN) ----------
/** Edificios singulares: aquí manda el LiDAR; en el resto solo corrige las plantas. */
const SINGULAR = /catedral|iglesia|parroquia|convento|clerec|palacio|universidad|colegio|escuelas|torre|capilla|ermita|monasterio|casa de las|casa lis|hospital del estudio|hospeder|mercado|casino|teatro/i;
const isSingular = (b) => HANDMADE_TYPES.test(b.t ?? '') || SINGULAR.test(b.n ?? b.of ?? '');
let measured = 0;
function applyLidar(b) {
  if (!above || b.m > 0 || b.part || b.fixed) return;
  const monument = isSingular(b);
  const got = measureHeight(b, above, { monument, h0: b.h });
  if (!got) return;
  b.h = got.h;
  if (got.rh && !b.rh) b.rh = got.rh;
  measured++;
}

// ---------- edificios del Catastro ----------
// Si hay datos del Catastro, sus huellas y plantas sustituyen a los edificios de OSM, salvo los
// monumentos modelados a mano. Las partes del Catastro heredan el nombre y el tipo del edificio
// de OSM que las contiene (para que una iglesia siga pareciendo una iglesia).
// Se guardan en un fichero aparte: son un producto derivado del Catastro, no de OSM.
const FLOOR_M = 3.3;
let catastro = null;
try {
  if ((await stat(CATASTRO_PARTS_FILE)).size > 0) catastro = JSON.parse(await readFile(CATASTRO_PARTS_FILE, 'utf8'));
} catch {}

/** Rejilla de 50 m para buscar qué polígonos contienen un punto sin recorrerlos todos. */
function gridIndex(items) {
  const cell = 50, map = new Map();
  items.forEach((it, i) => {
    const [x0, z0, x1, z1] = bboxOf(it.r);
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++)
      for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
        const k = gx + ',' + gz;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(i);
      }
  });
  return (x, z) => {
    const hits = map.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? [];
    return hits.filter((i) => pointInRing(x, z, items[i].r));
  };
}

let catBuildings = [];
let osmBuildings = buildings;
if (catastro) {
  const containing = gridIndex(buildings);
  const covered = new Set();
  let fichas = {};
  try { fichas = JSON.parse(await readFile(FICHAS_FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const groupOf = new Map(); // referencia catastral -> número de edificio
  for (const part of catastro.parts) {
    for (const p of part.polys) {
      const r = openRing(flat(Array.from({ length: p.r.length / 2 }, (_, i) => ({ lat: p.r[2 * i], lon: p.r[2 * i + 1] }))));
      if (r.length < 6) continue;
      const c = centroid(r);
      if (!inPlayArea(c, 50)) continue;
      const owners = containing(c[0], c[1]);
      owners.forEach((i) => covered.add(i));
      if (owners.some((i) => buildings[i].handmade)) continue;
      const ref = part.id.replace(/_part\d+$/, '');
      const owner = owners.map((i) => buildings[i]).find((b) => b.n || b.of || b.t);
      const holes = p.holes.map((h) => openRing(flat(Array.from({ length: h.length / 2 }, (_, i) => ({ lat: h[2 * i], lon: h[2 * i + 1] })))));
      let h = Math.min(part.f * FLOOR_M + 1, 60);
      // Una nave de iglesia cuenta como una planta: sin LiDAR no la dejamos más baja que el monumento de OSM
      if (!above && owner && HANDMADE_TYPES.test(owner.t ?? '')) h = Math.max(h, owner.h);
      if (!groupOf.has(ref)) groupOf.set(ref, 100_000 + groupOf.size);
      // Solo los campos con valor: el fichero pesa bastante menos (la web rellena el resto)
      const b = { r, h: Math.round(h * 10) / 10, g: groupOf.get(ref), p: part.f };
      if (fichas[ref] && fichas[ref] !== '?') b.f = fichas[ref];
      if (holes.length) b.holes = holes;
      if (owner?.n) b.n = owner.n;
      if (owner?.t) b.t = owner.t;
      if (owner?.of) b.of = owner.of;
      const [year, use] = catastro.buildings?.[ref] ?? [];
      if (year) b.y = year;
      if (use) b.u = use;
      applyLidar(b);
      if (relief.roofs[ref] && !b.rs) Object.assign(b, relief.roofs[ref]);
      catBuildings.push(b);
    }
  }
  const index = buildIndex(catBuildings, [...groupOf.keys()], roads);
  await writeFile(INDEX_FILE, JSON.stringify(index));
  // lo que nadie ha mirado aún toma la ficha de un edificio revisado parecido
  const guess = estimate(index, fichas), byGroup = new Map(index.map((e) => [e.g, guess.get(e.ref)]));
  for (const b of catBuildings) { const f = b.f ?? byGroup.get(b.g); if (f) b.f = f; }
  const known = new Set(index.filter((e) => !guess.has(e.ref)).map((e) => e.g));
  const seen = applyPhotoFichas(catBuildings, await readPhotoFichas(), (g) => known.has(g));
  console.log(`Fachadas: ${index.length - guess.size} con ficha propia, ${seen} descritas con fotos, ${guess.size - seen} estimadas`);
  // Se queda de OSM lo modelado a mano y lo que el Catastro no cubre (otro municipio, obras nuevas)
  osmBuildings = buildings.filter((b, i) => b.handmade || !covered.has(i));
}
// Los pisos que vuelan sobre los soportales (Gran Vía) solo están en OSM: heredan el edificio del Catastro que tocan
let adopted = 0;
for (const b of osmBuildings) {
  if (!(b.m > 2 && b.m < 7) || !b.part || HANDMADE_TYPES.test(b.t ?? '')) continue;
  let best = null, most = 1;
  for (const q of catBuildings) {
    if (q.n || Math.abs(q.r[0] - b.r[0]) > 80 || Math.abs(q.r[1] - b.r[1]) > 80) continue;
    let touch = 0;
    for (let i = 0; i < b.r.length; i += 2) for (let j = 0; j < q.r.length; j += 2) if (Math.hypot(b.r[i] - q.r[j], b.r[i + 1] - q.r[j + 1]) < 0.8) touch++;
    if (touch > most) { most = touch; best = q; }
  }
  if (!best) continue;
  adopted++;
  for (const k of ['g', 'y', 'u', 'f']) if (best[k] !== undefined) b[k] = best[k];
}
if (adopted) console.log(`Volúmenes sobre soportales unidos a su edificio: ${adopted}`);
for (const b of osmBuildings) {
  applyLidar(b);
  delete b.handmade;
  delete b.fixed;
}
console.log(`Alturas medidas con el LiDAR: ${measured} edificios`);

// ---------- agua y zonas verdes ----------
const water = [];
const rivers = [];
const green = [];
for (const el of els) {
  const t = el.tags ?? {};
  if (t.natural === 'water' || t.waterway === 'riverbank') {
    for (const poly of polygonsOf(el)) water.push(poly);
  } else if (t.waterway === 'river' && el.type === 'way') {
    rivers.push({ n: t.name ?? null, p: flat(el.geometry) });
  } else if (
    /^(park|garden|playground)$/.test(t.leisure ?? '') ||
    /^(grass|forest|meadow|recreation_ground|village_green)$/.test(t.landuse ?? '') ||
    /^(wood|scrub|grassland)$/.test(t.natural ?? '')
  ) {
    for (const poly of polygonsOf(el)) green.push({ ...poly, n: t.name ?? null, k: t.leisure ?? t.landuse ?? t.natural });
  }
}

// ---------- árboles, estatuas, fuentes y muralla ----------
const trees = [];
const props = [];
const cityWalls = [];
for (const el of els) {
  const t = el.tags ?? {};
  if (el.type === 'node') {
    const p = project(el.lat, el.lon);
    if (!inPlayArea(p)) continue;
    if (t.natural === 'tree') trees.push(...p);
    else if (/^(monument|memorial|statue|wayside_cross)$/.test(t.historic ?? '') || t.tourism === 'artwork') {
      if (/^(plaque|stolperstein|mural|graffiti|tilework)$/.test(t.memorial ?? t.artwork_type ?? '')) continue;
      props.push({ n: t.name ?? null, k: t.historic === 'wayside_cross' ? 'cross' : 'statue', p });
    } else if (t.amenity === 'fountain') props.push({ n: t.name ?? null, k: 'fountain', p });
  } else if (el.type === 'way' && el.geometry) {
    if (t.natural === 'tree_row') {
      // una hilera sin árboles sueltos: uno cada 8 m
      const g = flat(el.geometry);
      for (let i = 0; i + 3 < g.length; i += 2) {
        const len = Math.hypot(g[i + 2] - g[i], g[i + 3] - g[i + 1]);
        const k = Math.max(1, Math.round(len / 8));
        for (let j = 0; j < k; j++) {
          const p = [g[i] + ((g[i + 2] - g[i]) * j) / k, g[i + 1] + ((g[i + 3] - g[i + 1]) * j) / k].map((v) => Math.round(v * 10) / 10);
          if (inPlayArea(p)) trees.push(...p);
        }
      }
    } else if (t.barrier === 'city_wall' || t.historic === 'citywalls') {
      cityWalls.push({ p: flat(el.geometry), ...(relief.parapets.includes(el.id) ? { parapet: true } : {}), h: num(t.height) > 0 ? num(t.height) : 5 });
    } else if (t.amenity === 'fountain') {
      const g = openRing(flat(el.geometry));
      if (inPlayArea(centroid(g))) props.push({ n: t.name ?? null, k: 'fountain', p: centroid(g).map((v) => Math.round(v * 10) / 10) });
    }
  }
}

// ---------- muros de contención y tapias ----------
const barriers = cutBarriers({
  ...readBarriers(els, project, relief.wallHeights, relief.walls), roads: [...roads, ...sidewalksOf(els, project)], limit: HALF_SIZE_M,
  rings: [...osmBuildings.filter((b) => !(b.m > 2)), ...catBuildings].map((b) => b.r),
});

// Portadas medidas por sus jambas. Ya contienen su propio paso.
barriers.push(...relief.gates);

// ---------- barrios y lugares de interés ----------
const places = [];
const landmarks = [];
for (const el of els) {
  const t = el.tags ?? {};
  if (!t.name) continue;
  const pos =
    el.type === 'node' ? project(el.lat, el.lon)
    : el.geometry ? centroid(flat(el.geometry))
    : el.bounds ? project((el.bounds.minlat + el.bounds.maxlat) / 2, (el.bounds.minlon + el.bounds.maxlon) / 2)
    : null;
  if (!pos) continue;
  if (/^(neighbourhood|quarter|suburb)$/.test(t.place ?? '')) {
    places.push({ n: t.name, p: pos.map((v) => Math.round(v)) });
  } else if (t.tourism || t.historic || t.amenity === 'place_of_worship' || (t.building && /catedral|iglesia|convento|palacio|casa de las conchas|clerecía/i.test(t.name))) {
    if (!inPlayArea(pos, 100)) continue;
    // estatuas, cruceros y placas sueltas son decorado (props), no destinos de misiones ni atajos
    if (el.type === 'node' && !/^(attraction|museum|viewpoint)$/.test(t.tourism ?? '')) continue;
    landmarks.push({ n: t.name, p: pos.map((v) => Math.round(v)), k: t.historic ?? t.tourism ?? t.amenity ?? t.building });
  }
}
// Quita lugares duplicados (mismo nombre a menos de 60 m)
const dedupe = (arr) => arr.filter((a, i) =>
  arr.findIndex((b) => b.n === a.n && Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) < 60) === i);

// las calles estrechas se quedan con sitio para la acera (antes que los semáforos y pasos, que usan el ancho)
const fitted = fitWidths(roads, [...osmBuildings, ...catBuildings].map((b) => b.r), tagged);
const traffic = trafficNodes(els, project, new Map(roads.map((r) => [r.id, r])));
const inside = (l) => l.filter((q) => inPlayArea(q.p));
const city = {
  meta: {
    name: 'Salamanca',
    center: CENTER,
    halfSize: HALF_SIZE_M,
    generated: new Date().toISOString(),
    osmTimestamp: raw.osm3s?.timestamp_osm_base ?? null,
    attribution: '© colaboradores de OpenStreetMap (ODbL)',
  },
  roads, plazas, buildings: osmBuildings, water, rivers, green, trees, props, cityWalls, barriers,
  signals: inside(traffic.signals), crossings: inside(traffic.crossings), yields: inside(traffic.yields), humps: inside(traffic.humps),
  places: dedupe(places),
  landmarks: dedupe(landmarks),
};

await mkdir(dirname(OUT_FILE), { recursive: true });
const json = JSON.stringify(city);
await writeFile(OUT_FILE, json);

let catBytes = 0;
if (catastro) {
  const cat = {
    meta: {
      attribution: 'Edificios: elaboración propia a partir de datos de la Dirección General del Catastro',
      accessed: catastro.accessed,
    },
    buildings: catBuildings,
  };
  const cj = JSON.stringify(cat);
  catBytes = cj.length;
  await writeFile(CATASTRO_OUT_FILE, cj);
  console.log(`Generado ${CATASTRO_OUT_FILE} (${(cj.length / 1e6).toFixed(2)} MB): ${catBuildings.length} partes del Catastro, ${osmBuildings.length} edificios de OSM conservados`);
} else {
  console.log('Sin datos del Catastro: solo edificios de OSM.');
}

const named = new Set(roads.filter((r) => r.n).map((r) => r.n));
console.log(`Generado ${OUT_FILE} (${(json.length / 1e6).toFixed(2)} MB)`);
console.log(`  calzadas ajustadas al hueco entre fachadas: ${fitted}`);
console.log(`  calles: ${roads.length} tramos, ${named.size} nombres distintos`);
console.log(`  plazas: ${plazas.length}  edificios OSM: ${osmBuildings.length} (partes: ${parts.length})`);
if (bridgeReport.length) {
  const ok = bridgeReport.filter((b) => b.dk);
  console.log(`  puentes: ${ok.length} de ${bridgeReport.length} tramos con altura medida en el LiDAR`);
  const lines = new Map(); // nombre -> rango de alturas del tablero
  for (const { r, dk, low } of ok) {
    if (!r.n) continue;
    const [hi, under] = lines.get(r.n) ?? [-Infinity, Infinity];
    lines.set(r.n, [Math.max(hi, ...dk), Math.min(under, low)]);
  }
  const text = [...lines].map(([n, [hi, under]]) => `${n}: tablero a ${(hi - under).toFixed(1)} m sobre lo que cruza`);
  for (const t of text) console.log(`    ${t}`);
  if (process.env.GITHUB_ACTIONS) {
    console.log(`::notice title=Puentes (LiDAR)::${ok.length}/${bridgeReport.length} tramos medidos. ${text.slice(0, 15).join(' · ')}`);
  }
}
console.log(`  agua: ${water.length}  verde: ${green.length}  barrios: ${city.places.length}  lugares: ${city.landmarks.length}  árboles: ${trees.length / 2}  estatuas y fuentes: ${props.length}  muralla: ${cityWalls.length}  muros: ${barriers.length}  semáforos: ${city.signals.length}  pasos: ${city.crossings.length}  cedas: ${city.yields.length}  resaltos: ${city.humps.length}`);
for (const must of [/catedral/i, /calixto/i, /puente romano/i, /plaza mayor/i]) {
  const hit = [...named, ...city.landmarks.map((l) => l.n), ...plazas.map((p) => p.n), ...buildings.map((b) => b.n), ...green.map((g) => g.n)]
    .find((n) => n && must.test(n));
  console.log(`  ${must.source}: ${hit ?? 'NO ENCONTRADO'}`);
}
if (process.env.GITHUB_ACTIONS) {
  // Resumen visible en la pestaña de checks del PR
  console.log(`::notice title=Ciudad generada::calles ${roads.length}, edificios OSM ${osmBuildings.length}, partes del Catastro ${catBuildings.length}, city.json ${(json.length / 1e6).toFixed(2)} MB, catastro.json ${(catBytes / 1e6).toFixed(2)} MB`);
}
