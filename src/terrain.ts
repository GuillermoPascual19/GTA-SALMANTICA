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
}

let grid: { x0: number; z0: number; step: number; n: number; h: Float32Array } | null = null;

export function setTerrain(t: TerrainFile) {
  const bin = atob(t.h);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const dv = new DataView(bytes.buffer);
  const h = new Float32Array(t.n * t.n);
  if (bytes.length < h.length * 2) throw new Error('terrain.json incompleto');
  for (let i = 0; i < h.length; i++) h[i] = dv.getInt16(i * 2, true) / 10;
  grid = { x0: t.origin[0], z0: t.origin[1], step: t.step, n: t.n, h };
}

/** Altura del suelo (bilineal; fuera de la rejilla se prolonga el borde). */
export function groundY(x: number, z: number): number {
  const g = grid;
  if (!g) return 0;
  const fx = Math.min(g.n - 1.0001, Math.max(0, (x - g.x0) / g.step));
  const fz = Math.min(g.n - 1.0001, Math.max(0, (z - g.z0) / g.step));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const r = j * g.n + i;
  const a = g.h[r], b = g.h[r + 1], c = g.h[r + g.n], d = g.h[r + g.n + 1];
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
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

/** Distancia al cuadrado de (x, z) al segmento a-b. */
function segDist2(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  const px = ax + dx * t - x, pz = az + dz * t - z;
  return px * px + pz * pz;
}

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
  const soft = gaussGrid(g.h, n, opt.sigma / step);
  for (let k = 0; k < g.h.length; k++) {
    const m = mask[k];
    if (m > 0) g.h[k] += (soft[k] - g.h[k]) * m * m * (3 - 2 * m);
  }
}

// ---------- superficie transitable: suelo o tablero de puente ----------
interface BridgeSeg { ax: number; az: number; bx: number; bz: number; ya: number; yb: number; half: number; rail: number }
/** Barandilla o pretil con su franja de altura: solo choca quien está a esa altura (se puede pasar por debajo). */
export interface Rail { ax: number; az: number; bx: number; bz: number; y0: number; y1: number }
const CELL = 32;
let bridges = new Map<number, BridgeSeg[]>();
let rails: Rail[] = [];
let lift = 0;
const cellKey = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** Tableros de puente (altura absoluta en cada vértice) y altura extra de las capas de calle. */
export function setWalkSurface(list: { p: number[]; w: number; deck: number[] }[], layerLift: number) {
  lift = layerLift;
  bridges = new Map();
  rails = [];
  for (const b of list) {
    for (let i = 0; i + 3 < b.p.length; i += 2) {
      const s: BridgeSeg = {
        ax: b.p[i], az: b.p[i + 1], bx: b.p[i + 2], bz: b.p[i + 3], ya: b.deck[i / 2], yb: b.deck[i / 2 + 1],
        half: b.w / 2 + 3, rail: b.w / 2 + 0.25,
      };
      // rejilla: cada tramo se apunta en las celdas que toca su caja (más el margen lateral)
      const i0 = Math.floor((Math.min(s.ax, s.bx) - s.half) / CELL), i1 = Math.floor((Math.max(s.ax, s.bx) + s.half) / CELL);
      const j0 = Math.floor((Math.min(s.az, s.bz) - s.half) / CELL), j1 = Math.floor((Math.max(s.az, s.bz) + s.half) / CELL);
      for (let x = i0; x <= i1; x++) for (let z = j0; z <= j1; z++) {
        const k = cellKey(x, z);
        let l = bridges.get(k);
        if (!l) bridges.set(k, (l = []));
        l.push(s);
      }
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
 * Altura de la superficie más alta en (x, z) que no esté por encima de `maxY`: el suelo, o el tablero
 * de un puente si se está encima. Con `maxY` quien va por debajo de un puente sigue en el suelo.
 */
export function surfaceAt(x: number, z: number, maxY = Infinity): number {
  let y = groundY(x, z);
  const list = bridges.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (list) for (const s of list) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const t = ((x - s.ax) * dx + (z - s.az) * dz) / l2;
    if (t < 0 || t > 1) continue;
    const px = s.ax + dx * t - x, pz = s.az + dz * t - z;
    if (px * px + pz * pz > s.half * s.half) continue;
    const deck = s.ya + (s.yb - s.ya) * t;
    if (deck + lift <= maxY) y = Math.max(y, deck);
  }
  return y + lift;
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
