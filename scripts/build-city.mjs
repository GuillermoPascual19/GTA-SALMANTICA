// Convierte el volcado de OSM en un fichero compacto que carga el navegador.
// Coordenadas en metros locales (x = este, z = sur) relativas a la Plaza Mayor.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { RAW_FILE, OUT_FILE, CENTER, HALF_SIZE_M, project } from './config.mjs';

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

function bboxOf(pts) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
    z0 = Math.min(z0, pts[i + 1]); z1 = Math.max(z1, pts[i + 1]);
  }
  return [x0, z0, x1, z1];
}
function centroid(pts) {
  let x = 0, z = 0;
  const n = pts.length / 2;
  for (let i = 0; i < pts.length; i += 2) { x += pts[i]; z += pts[i + 1]; }
  return [x / n, z / n];
}
function pointInRing(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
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
const SKIP_HIGHWAY = new Set(['construction', 'proposed', 'platform', 'bus_stop', 'elevator', 'corridor', 'raceway']);

const roads = [];
const plazas = [];
for (const el of els) {
  const t = el.tags;
  if (!t?.highway || el.type !== 'way' || !el.geometry || SKIP_HIGHWAY.has(t.highway)) continue;
  if (t.area === 'yes' || t['area:highway']) {
    // Plazas peatonales (la Plaza Mayor es un área peatonal en OSM)
    for (const poly of polygonsOf(el)) plazas.push({ n: t.name ?? null, ...poly });
    continue;
  }
  const kind = ROAD_WIDTH[t.highway] ? t.highway : 'unclassified';
  let w = num(t.width);
  if (!(w > 1 && w < 40)) {
    const lanes = num(t.lanes);
    w = lanes > 0 && ROAD_WIDTH[kind] >= 7 ? Math.max(ROAD_WIDTH[kind], lanes * 3.4) : ROAD_WIDTH[kind];
  }
  if (t.footway === 'sidewalk' || t.footway === 'crossing') continue; // las aceras se generan con la calzada
  roads.push({
    id: el.id,
    n: t.name ?? null,
    k: kind,
    w: Math.round(w * 10) / 10,
    o: t.oneway === 'yes' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0,
    b: t.bridge && t.bridge !== 'no' ? 1 : 0,
    tu: t.tunnel && t.tunnel !== 'no' ? 1 : 0,
    l: num(t.layer) || 0,
    p: flat(el.geometry),
  });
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

const parts = [];
for (const el of partEls) {
  for (const poly of polygonsOf(el)) {
    if (!inPlayArea(centroid(poly.r), 50)) continue;
    const { h, m } = heightOf({ ...el.tags, building: el.tags['building:part'] }, 4);
    parts.push({ ...poly, h, m, c: el.tags['building:colour'] ?? el.tags['colour'] ?? null, part: 1 });
  }
}

const buildings = [];
for (const el of buildingEls) {
  for (const poly of polygonsOf(el)) {
    const c = centroid(poly.r);
    if (!inPlayArea(c, 50)) continue;
    // Regla de "Simple 3D Buildings": si el contorno tiene partes, se pintan las partes.
    const bb = bboxOf(poly.r);
    const hasParts = parts.some((p) => {
      const pc = centroid(p.r);
      return pc[0] >= bb[0] && pc[0] <= bb[2] && pc[1] >= bb[1] && pc[1] <= bb[3] && pointInRing(pc[0], pc[1], poly.r);
    });
    if (hasParts) continue;
    const { h, m } = heightOf(el.tags, 4);
    buildings.push({
      ...poly, h, m,
      c: el.tags['building:colour'] ?? null,
      n: el.tags.name ?? null,
      t: el.tags.building === 'yes' ? null : el.tags.building,
    });
  }
}
for (const p of parts) buildings.push(p);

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
    landmarks.push({ n: t.name, p: pos.map((v) => Math.round(v)), k: t.historic ?? t.tourism ?? t.amenity ?? t.building });
  }
}
// Quita lugares duplicados (mismo nombre a menos de 60 m)
const dedupe = (arr) => arr.filter((a, i) =>
  arr.findIndex((b) => b.n === a.n && Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) < 60) === i);

const city = {
  meta: {
    name: 'Salamanca',
    center: CENTER,
    halfSize: HALF_SIZE_M,
    generated: new Date().toISOString(),
    osmTimestamp: raw.osm3s?.timestamp_osm_base ?? null,
    attribution: '© colaboradores de OpenStreetMap (ODbL)',
  },
  roads, plazas, buildings, water, rivers, green,
  places: dedupe(places),
  landmarks: dedupe(landmarks),
};

await mkdir(dirname(OUT_FILE), { recursive: true });
const json = JSON.stringify(city);
await writeFile(OUT_FILE, json);

const named = new Set(roads.filter((r) => r.n).map((r) => r.n));
console.log(`Generado ${OUT_FILE} (${(json.length / 1e6).toFixed(2)} MB)`);
console.log(`  calles: ${roads.length} tramos, ${named.size} nombres distintos`);
console.log(`  plazas: ${plazas.length}  edificios: ${buildings.length} (partes: ${parts.length})`);
console.log(`  agua: ${water.length}  verde: ${green.length}  barrios: ${city.places.length}  lugares: ${city.landmarks.length}`);
for (const must of [/catedral/i, /calixto/i, /puente romano/i, /plaza mayor/i]) {
  const hit = [...named, ...city.landmarks.map((l) => l.n), ...plazas.map((p) => p.n), ...buildings.map((b) => b.n), ...green.map((g) => g.n)]
    .find((n) => n && must.test(n));
  console.log(`  ${must.source}: ${hit ?? 'NO ENCONTRADO'}`);
}
