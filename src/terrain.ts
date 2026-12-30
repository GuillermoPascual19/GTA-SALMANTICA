import { segDist2, type Segment } from './geometry';
import { SpatialGrid } from './spatialGrid';
import type { Hump } from './types';
import { waterDepth } from './water';

/**
 * Relieve: altura del suelo en cualquier punto (metros, relativa a la Plaza Mayor).
 * Sin public/city/terrain.json todo es plano (altura 0), como antes.
 */
export interface TerrainFile {
  meta: { attribution: string; baseElevation: number };
  origin: [number, number];
  step: number;
  n: number;
  h: string; // Int16 LE en base64, decímetros
  /** Cortados (murallas, taludes): celdas (Int32) y sus (sub+1)² correcciones (Int16, centímetros). Ver scripts/terrain-cliffs.mjs. */
  fine?: { sub: number; cells: string; d: string }[];
  /** Nodos junto a un muro de contención (Int32) y peso (Uint8) con el que su bancal manda sobre el alisado de las calles. */
  hold?: { nodes: string; w: string };
}

interface Cliff { sub: number; d: Float32Array }
let grid: { x0: number; z0: number; step: number; n: number; h: Float32Array; fine: Map<number, Cliff>; /** Número de orden en `cliffs` + 1 de cada celda, o 0: se mira en cada consulta y un Map era lento. */ slot: Uint16Array | Uint32Array; cliffs: Cliff[]; hold: Map<number, number> } | null = null;

function bytesOf(s: string) {
  const bin = atob(s), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new DataView(bytes.buffer);
}

export function setTerrain(t: TerrainFile) {
  const dv = bytesOf(t.h);
  const h = new Float32Array(t.n * t.n);
  if (dv.byteLength < h.length * 2) throw new Error('terrain.json incompleto');
  for (let i = 0; i < h.length; i++) h[i] = dv.getInt16(i * 2, true) / 10;
  const fine = new Map<number, Cliff>();
  for (const f of t.fine ?? []) {
    const { sub } = f, cells = bytesOf(f.cells), d = bytesOf(f.d), m = (sub + 1) ** 2;
    if (d.byteLength * 2 < cells.byteLength * m) throw new Error('terrain.json: cortados incompletos');
    for (let c = 0; c < cells.byteLength / 4; c++) {
      fine.set(cells.getInt32(c * 4, true), { sub, d: Float32Array.from({ length: m }, (_, k) => d.getInt16((c * m + k) * 2, true) / 100) });
    }
  }
  const hold = new Map<number, number>();
  if (t.hold) {
    const nodes = bytesOf(t.hold.nodes), w = bytesOf(t.hold.w);
    if (w.byteLength * 4 < nodes.byteLength) throw new Error('terrain.json: muros incompletos');
    for (let i = 0; i < nodes.byteLength / 4; i++) hold.set(nodes.getInt32(i * 4, true), w.getUint8(i) / 255);
  }
  const cliffs = [...fine.values()], slot = new (cliffs.length < 65535 ? Uint16Array : Uint32Array)(t.n * t.n);
  let at = 0;
  for (const cell of fine.keys()) slot[cell] = ++at;
  grid = { x0: t.origin[0], z0: t.origin[1], step: t.step, n: t.n, h, fine, slot, cliffs, hold };
}

/** Altura del suelo (bilineal, más la corrección de los cortados; fuera de la rejilla se prolonga el borde). */
export function groundY(x: number, z: number): number {
  const g = grid;
  if (!g) return 0;
  const fx = Math.min(g.n - 1.0001, Math.max(0, (x - g.x0) / g.step));
  const fz = Math.min(g.n - 1.0001, Math.max(0, (z - g.z0) / g.step));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const r = j * g.n + i;
  const y = bilinear(g.h, r, g.n, u, v), k = g.slot[r];
  if (!k) return y;
  const f = g.cliffs[k - 1];
  const a = Math.min(f.sub - 1, Math.floor(u * f.sub)), b = Math.min(f.sub - 1, Math.floor(v * f.sub));
  return y + bilinear(f.d, b * (f.sub + 1) + a, f.sub + 1, u * f.sub - a, v * f.sub - b);
}

const bilinear = (h: Float32Array, k: number, n: number, u: number, v: number) =>
  (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + n] * (1 - u) + h[k + n + 1] * u) * v;

/** En cuántas partes por lado se divide la celda del relieve que contiene (x, z): más de una junto a un cortado. */
export function groundDetail(x: number, z: number): number {
  const g = grid;
  if (!g) return 1;
  const i = Math.floor((x - g.x0) / g.step), j = Math.floor((z - g.z0) / g.step);
  const k = i >= 0 && j >= 0 && i < g.n && j < g.n ? g.slot[j * g.n + i] : 0;
  return k ? g.cliffs[k - 1].sub : 1;
}

/** Altura más baja del suelo bajo un contorno (para asentar edificios sin que floten). */
export function minGroundOnRing(r: number[]): number {
  let m = Infinity;
  for (let i = 0; i < r.length; i += 2) m = Math.min(m, groundY(r[i], r[i + 1]));
  return Number.isFinite(m) ? m : 0;
}

/** Normal del suelo (diferencias centrales a 2 m). */
export function groundNormal(x: number, z: number): [number, number, number] {
  const e = 2;
  const dx = groundY(x + e, z) - groundY(x - e, z);
  const dz = groundY(x, z + e) - groundY(x, z - e);
  const nx = -dx, ny = 2 * e, nz = -dz;
  const l = Math.hypot(nx, ny, nz);
  return [nx / l, ny / l, nz / l];
}

export const hasTerrain = () => grid !== null;

/** Rejilla del relieve (origen, paso y lado), para alinear con ella la malla del suelo. */
export const terrainGrid = () => (grid ? { x0: grid.x0, z0: grid.z0, step: grid.step, n: grid.n } : null);

/** Desenfoque gaussiano separable de la rejilla (sigma en celdas). */
function gaussGrid(h: Float32Array, n: number, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const w: number[] = [];
  let sum = 0;
  for (let k = -r; k <= r; k++) { const v = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(v); sum += v; }
  for (let k = 0; k < w.length; k++) w[k] /= sum;
  const tmp = new Float32Array(h.length), out = new Float32Array(h.length);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let a = 0;
    for (let k = -r; k <= r; k++) a += w[k + r] * h[j * n + Math.min(n - 1, Math.max(0, i + k))];
    tmp[j * n + i] = a;
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let a = 0;
    for (let k = -r; k <= r; k++) a += w[k + r] * tmp[Math.min(n - 1, Math.max(0, j + k)) * n + i];
    out[j * n + i] = a;
  }
  return out;
}

/** Cuánto se suaviza el relieve bajo las calzadas (sigma en metros) y hasta dónde llega el efecto. */
export const ROAD_SMOOTH = { sigma: 14, inner: 4, fade: 12 };

/**
 * Alisa el relieve bajo las calzadas. El MDT05 del IGN, remuestreado cada 8 m, trae ondulaciones de
 * decenas de centímetros en las calles (restos del filtrado de edificios y coches del LiDAR, metros enteros
 * del WCS) y la interpolación bilineal las convierte en cambios bruscos de pendiente cada 8 m: el coche
 * cabeceaba como si hubiera baches y el césped del suelo base asomaba por la calzada. Las calles de verdad
 * tienen rasantes suaves, así que bajo cada calzada (más `inner` m) el relieve pasa a ser su versión
 * desenfocada (gaussiana de `sigma` m), con transición en `fade` m. Fuera de las calles (laderas del río,
 * parques) no cambia nada. Todo lo que pisa el suelo (calles, aceras, edificios, físicas, tráfico) lee
 * esta misma rejilla, así que sigue casando entre sí.
 */
export function smoothUnderRoads(roads: readonly { p: number[]; w: number }[], opt = ROAD_SMOOTH) {
  const g = grid;
  if (!g || roads.length === 0) return;
  const { n, step, x0, z0 } = g;
  const mask = new Float32Array(n * n);
  for (const r of roads) {
    const reach = r.w / 2 + opt.inner + opt.fade;
    for (let s = 0; s + 3 < r.p.length; s += 2) {
      const ax = r.p[s], az = r.p[s + 1], bx = r.p[s + 2], bz = r.p[s + 3];
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / step));
      const i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + reach - x0) / step));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - z0) / step));
      const j1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + reach - z0) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.sqrt(segDist2(x0 + i * step, z0 + j * step, ax, az, bx, bz)) - r.w / 2 - opt.inner;
        const m = d <= 0 ? 1 : 1 - d / opt.fade;
        if (m > mask[j * n + i]) mask[j * n + i] = m;
      }
    }
  }
  const soft = gaussGrid(g.h, n, opt.sigma / step), before = g.h.slice();
  for (let k = 0; k < g.h.length; k++) {
    const m = mask[k];
    if (m > 0) g.h[k] += (soft[k] - g.h[k]) * m * m * (3 - 2 * m);
  }
  // en la calzada manda la rasante suave: la corrección de los cortados se apaga al acercarse, salvo junto a un muro de
  // contención, donde alisar juntas la calle de arriba y la de abajo convertiría el escalón en una cuesta
  const hold = new Float32Array(g.hold.size ? n * n : 0);
  for (const [k, w] of g.hold) hold[k] = w;
  for (const [k, { sub, d }] of g.fine) {
    if (!(mask[k] || mask[k + 1] || mask[k + n] || mask[k + n + 1])) continue;
    for (let q = 0; q < d.length; q++) {
      const u = (q % (sub + 1)) / sub, v = Math.floor(q / (sub + 1)) / sub;
      const terrace = bilinear(before, k, n, u, v) + d[q] - bilinear(g.h, k, n, u, v), w = hold.length ? bilinear(hold, k, n, u, v) : 0;
      d[q] = d[q] * (1 - bilinear(mask, k, n, u, v)) * (1 - w) + terrace * w;
    }
  }
}

// ---------- superficie transitable: suelo o tablero de puente ----------
/** `ja`, `jb`: en ese extremo sigue otro tramo del mismo puente; por fuera de la curva queda una cuña que hay que tapar. */
interface BridgeSeg extends Segment { ya: number; yb: number; half: number; rail: number; ja: boolean; jb: boolean }
/** Barandilla o pretil con su franja de altura: solo choca quien está a esa altura (se puede pasar por debajo). */
export interface Rail extends Segment { y0: number; y1: number }
const CELL = 32;
let bridges = new SpatialGrid<BridgeSeg>(CELL);
let rails: Rail[] = [];
let lift = 0;
let waterLift = 0;

/** Tableros de puente (altura absoluta en cada vértice) y altura extra de las capas de calle y de agua. */
export function setWalkSurface(list: { p: number[]; w: number; deck: number[] }[], layerLift: number, waterLayer = 0) {
  lift = layerLift;
  waterLift = waterLayer;
  bridges = new SpatialGrid(CELL);
  rails = [];
  for (const b of list) {
    for (let i = 0; i + 3 < b.p.length; i += 2) {
      const s: BridgeSeg = {
        ax: b.p[i], az: b.p[i + 1], bx: b.p[i + 2], bz: b.p[i + 3], ya: b.deck[i / 2], yb: b.deck[i / 2 + 1],
        half: b.w / 2 + 3, rail: b.w / 2 + 0.25,
        ja: i > 0, jb: i + 5 < b.p.length,
      };
      bridges.addSegment(s, s, s.half);
      // pretiles a los dos lados (los mismos que dibuja city.ts): de 0,6 m bajo el tablero a 1 m sobre él
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (len < 0.05) continue;
      const ox = (-(s.bz - s.az) / len) * s.rail, oz = ((s.bx - s.ax) / len) * s.rail;
      for (const sg of [1, -1]) {
        rails.push({
          ax: s.ax + ox * sg, az: s.az + oz * sg, bx: s.bx + ox * sg, bz: s.bz + oz * sg,
          y0: Math.min(s.ya, s.yb) - 0.6, y1: Math.max(s.ya, s.yb) + 1.0,
        });
      }
    }
  }
}

/** Pretiles de los puentes, para el colisionador. */
export const bridgeRails = (): readonly Rail[] => rails;

/**
 * Altura de la superficie más alta en (x, z) que no esté por encima de `maxY`: el suelo (en el agua, el fondo), o el tablero
 * de un puente si se está encima. Con `maxY` quien va por debajo de un puente sigue en el suelo.
 */
export function surfaceAt(x: number, z: number, maxY = Infinity): number {
  const g = groundY(x, z);
  const list = bridges.near(x, z);
  let deck = -Infinity, wedge = -Infinity;
  if (list) for (const s of list) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const u = ((x - s.ax) * dx + (z - s.az) * dz) / l2, t = Math.min(1, Math.max(0, u));
    if (u < 0 ? !s.ja : u > 1 && !s.jb) continue;
    const px = s.ax + dx * t - x, pz = s.az + dz * t - z;
    if (px * px + pz * pz > s.half * s.half) continue;
    const y = s.ya + (s.yb - s.ya) * t;
    if (y + lift > maxY) continue;
    if (u === t) deck = Math.max(deck, y); else wedge = Math.max(wedge, y);
  }
  if (deck === -Infinity) deck = wedge;
  // en los estribos el relieve puede quedar por encima del tablero: ahí se pisa el relieve, no el fondo del río
  return (deck > -Infinity ? Math.max(g, deck) : g - waterDepth(x, z)) + humpY(x, z) + lift;
}

/** Altura de la lámina de agua en (x, z), o -Infinity donde no cubre nada. El relieve ya mide la lámina. */
export function waterLevel(x: number, z: number): number {
  return waterDepth(x, z) > 0 ? groundY(x, z) + waterLift : -Infinity;
}

// ---------- resaltos de la calzada ----------
let humps = new SpatialGrid<Hump>(8);

/** Resaltos que notan las ruedas: pasos sobreelevados, lomos y badenes. */
export function setHumps(list: readonly Hump[]) {
  humps = new SpatialGrid(8);
  for (const h of list) { const r = h.w / 2 + 4; humps.add(h.p[0] - r, h.p[1] - r, h.p[0] + r, h.p[1] + r, h); }
}

/**
 * Perfil a `a` m del centro, según la Orden FOM/3053/2008: paso sobreelevado de 10 cm con 4 m de meseta y rampas de 1 m
 * (vías a 30 km/h), y lomo de 6 cm en 4 m. Las bandas sonoras apenas levantan: solo se pintan.
 */
export function humpProfile(k: Hump['k'], a: number) {
  const d = Math.abs(a);
  if (k === 'paso') return 0.1 * Math.max(0, Math.min(1, 3 - d));
  if (k === 'lomo') return 0.06 * Math.max(0, 1 - (d / 2) ** 2);
  if (k === 'baden') return -0.05 * Math.max(0, 1 - (d / 1.5) ** 2);
  return 0;
}

/** Lo que sube (o baja) la calzada en (x, z) por un resalto. */
export function humpY(x: number, z: number) {
  const l = humps.near(x, z);
  if (l) for (const h of l) {
    const dx = x - h.p[0], dz = z - h.p[1];
    if (Math.abs(dz * h.u[0] - dx * h.u[1]) <= h.w / 2) { const y = humpProfile(h.k, dx * h.u[0] + dz * h.u[1]); if (y) return y; }
  }
  return 0;
}

/** Altura a la que pisan personas y ruedas: el suelo, o el tablero si se está sobre un puente. */
export function surfaceY(x: number, z: number): number {
  return surfaceAt(x, z);
}

/** Cabeceo (rad) de algo de longitud `len` que mira hacia `yaw` sobre la superficie. */
export function pitchAt(x: number, z: number, yaw: number, len: number): number {
  const fx = Math.sin(yaw) * len / 2, fz = Math.cos(yaw) * len / 2;
  return -Math.atan2(surfaceY(x + fx, z + fz) - surfaceY(x - fx, z - fz), len);
}
