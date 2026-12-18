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

// ---------- superficie transitable: suelo o tablero de puente ----------
interface BridgeSeg { ax: number; az: number; bx: number; bz: number; ya: number; yb: number; half: number }
let bridges: BridgeSeg[] = [];
let lift = 0;

/** Tableros de puente (altura absoluta en cada vértice) y altura extra de las capas de calle. */
export function setWalkSurface(list: { p: number[]; w: number; deck: number[] }[], layerLift: number) {
  lift = layerLift;
  bridges = [];
  for (const b of list) {
    for (let i = 0; i + 3 < b.p.length; i += 2) {
      bridges.push({ ax: b.p[i], az: b.p[i + 1], bx: b.p[i + 2], bz: b.p[i + 3], ya: b.deck[i / 2], yb: b.deck[i / 2 + 1], half: b.w / 2 + 3 });
    }
  }
}

/** Altura a la que pisan personas y ruedas: el suelo, o el tablero si se está sobre un puente. */
export function surfaceY(x: number, z: number): number {
  let y = groundY(x, z);
  for (const s of bridges) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const t = ((x - s.ax) * dx + (z - s.az) * dz) / l2;
    if (t < 0 || t > 1) continue;
    const px = s.ax + dx * t - x, pz = s.az + dz * t - z;
    if (px * px + pz * pz > s.half * s.half) continue;
    y = Math.max(y, s.ya + (s.yb - s.ya) * t);
  }
  return y + lift;
}

/** Cabeceo (rad) de algo de longitud `len` que mira hacia `yaw` sobre la superficie. */
export function pitchAt(x: number, z: number, yaw: number, len: number): number {
  const fx = Math.sin(yaw) * len / 2, fz = Math.cos(yaw) * len / 2;
  return -Math.atan2(surfaceY(x + fx, z + fz) - surfaceY(x - fx, z - fz), len);
}
