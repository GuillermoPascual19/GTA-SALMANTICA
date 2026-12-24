// Índice de edificios para el taller de fichas: referencia catastral, calle a la que da, ancho y rumbo de la
// fachada principal, plantas y año. Lo escribe build-city.mjs en data/raw/ (no se publica): solo lo usan las herramientas.
import { CENTER, HALF_SIZE_M } from './config.mjs';
import { pointInRing, bboxOf } from './rings.mjs';

const CELL = 40;
const M_LAT = 111_320, M_LON = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);
export const toLatLon = (x, z) => [CENTER.lat - z / M_LAT, CENTER.lon + x / M_LON];

function grid(items, boxOf) {
  const map = new Map();
  for (const it of items) {
    const [x0, z0, x1, z1] = boxOf(it);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = i + ',' + j;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(it);
    }
  }
  return (x, z) => map.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? [];
}

/** Punto más cercano de un segmento: [distancia, x, z]. */
function nearest(x, z, s) {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l)) : 0;
  const px = s.ax + dx * t, pz = s.az + dz * t;
  return [Math.hypot(x - px, z - pz), px, pz];
}

/** `parts`: partes del Catastro con su grupo `g`; `refs[i]`: referencia del grupo 100000 + i. */
export function buildIndex(parts, refs, roads) {
  const at = grid(parts, (p) => bboxOf(p.r));
  const segs = [];
  for (const r of roads) if (!r.tu && r.n) for (let i = 0; i + 3 < r.p.length; i += 2) segs.push({ ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], r });
  const near = grid(segs, (s) => [Math.min(s.ax, s.bx) - 25, Math.min(s.az, s.bz) - 25, Math.max(s.ax, s.bx) + 25, Math.max(s.az, s.bz) + 25]);
  const groups = new Map();
  for (const p of parts) (groups.get(p.g) ?? groups.set(p.g, []).get(p.g)).push(p);
  const out = [];
  for (const [g, own] of groups) {
    const edges = [];
    for (const p of own) {
      const n = p.r.length / 2;
      let area = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += p.r[i * 2] * p.r[j * 2 + 1] - p.r[j * 2] * p.r[i * 2 + 1]; }
      const s = area > 0 ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = p.r[i * 2], az = p.r[i * 2 + 1], bx = p.r[j * 2], bz = p.r[j * 2 + 1], len = Math.hypot(bx - ax, bz - az);
        if (len < 1) continue;
        const nx = ((bz - az) / len) * s, nz = (-(bx - ax) / len) * s, mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (at(mx + nx * 0.5, mz + nz * 0.5).some((q) => q !== p && pointInRing(mx + nx * 0.5, mz + nz * 0.5, q.r))) continue;
        let best = null;
        for (const q of near(mx + nx, mz + nz)) {
          const c = nearest(mx + nx, mz + nz, q);
          if ((c[1] - mx) * nx + (c[2] - mz) * nz <= 0) continue;
          if (c[0] < 25 && (!best || c[0] < best.c[0])) best = { c, r: q.r };
        }
        if (best) edges.push({ len, nx, nz, mx, mz, p, d: best.c[0], n: best.r.n });
      }
    }
    // la fachada principal junta los tramos con la misma orientación y calle
    let main = null;
    for (const e of edges) {
      const same = edges.filter((o) => o.n === e.n && o.nx * e.nx + o.nz * e.nz > 0.97), len = same.reduce((a, o) => a + o.len, 0);
      const score = Math.min(40, len) / (3 + e.d) + e.len * 1e-3;
      if (!main || score > main.score) main = { ...e, w: len, score };
    }
    const tall = own.reduce((a, b) => (b.h > a.h ? b : a));
    const x = main?.mx ?? own[0].r[0], z = main?.mz ?? own[0].r[1];
    if (Math.abs(x) > HALF_SIZE_M + 40 || Math.abs(z) > HALF_SIZE_M + 40) continue;
    const front = main?.p ?? tall;
    out.push({
      ref: refs[g - 100_000], g, calle: main?.n ?? null, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10,
      ancho: main ? Math.round(main.w * 10) / 10 : 0,
      /** Rumbo desde el que se ve la fachada, como en shots.config.mjs (0 = desde el sur, 90 = desde el este). */
      rumbo: main ? Math.round(((Math.atan2(main.nx, main.nz) * 180) / Math.PI + 360) % 360) : 0,
      plantas: front.p ?? 0, alto: front.h, ano: front.y ?? 0, uso: front.u ?? '',
      ...(own.some((b) => b.n || b.of) ? { nombre: own.find((b) => b.n || b.of).n ?? own.find((b) => b.of).of } : {}),
    });
  }
  return out;
}
