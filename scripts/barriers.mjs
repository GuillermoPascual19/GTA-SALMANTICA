// Muros de contención y tapias de OSM: dónde cierran el paso de verdad y dónde hay que dejar hueco.
// OSM dibuja el muro entero; las calles, caminos y escaleras que lo cruzan dicen por dónde se pasa.
import { bboxOf, pointInRing } from './rings.mjs';

const STEP = 0.5; // m: el muro se mira a trozos de medio metro
const SPARE = 0.5; // m libres a cada lado de lo que cruza
const GATE = 1.8; // m a cada lado de una puerta
const FLUSH = 0.6; // m: una tapia así de pegada a una fachada, y paralela, es la propia fachada
const MIN_RUN = 1.5; // m: un trozo suelto más corto no se guarda

const WALL = /^(retaining_wall|wall)$/;
const OPENING = /^(gate|entrance|lift_gate|swing_gate|sally_port|bollard|cycle_barrier|kissing_gate|turnstile)$/;
const CAR = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street)(_link)?$/;

/** Muros [{ p, k: 'r' contención | 'w' tapia, h? }] y puertas [[x, z]] del volcado de OSM. */
export function readBarriers(els, project, heights = {}, extra = []) {
  const walls = [...extra], gates = [];
  for (const el of els) {
    const b = el.tags?.barrier;
    if (el.type === 'node' && OPENING.test(b ?? '')) gates.push(project(el.lat, el.lon));
    if (el.type !== 'way' || !WALL.test(b ?? '') || !el.geometry || el.tags.tunnel || el.tags.location === 'underground') continue;
    const h = parseFloat(el.tags.height ?? heights[el.id]);
    walls.push({ p: el.geometry.flatMap((g) => project(g.lat, g.lon)), k: b === 'wall' ? 'w' : 'r', ...(h > 0.3 && h < 15 ? { h } : {}) });
  }
  return { walls, gates };
}

/** Aceras y pasos dibujados aparte: el juego los genera con la calzada, pero si cruzan un muro también hay que dejarles hueco. */
export const sidewalksOf = (els, project) => els
  .filter((el) => el.type === 'way' && el.geometry && /^(sidewalk|crossing)$/.test(el.tags?.footway ?? ''))
  .map((el) => ({ p: el.geometry.flatMap((g) => project(g.lat, g.lon)), w: 2, k: 'footway' }));

/** Distancia de (x, z) al tramo [ax, az, bx, bz] y seno del ángulo entre el tramo y la dirección (ux, uz). */
function toSegment(x, z, s, ux, uz) {
  const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / l2));
  return [Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t), Math.abs(ux * dz - uz * dx) / Math.sqrt(l2)];
}

/** ¿Va el trozo de muro en (x, z) pegado a lo largo de un lado de la huella? */
function flush(x, z, ux, uz, r) {
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, [d, sin] = toSegment(x, z, [r[i], r[i + 1], r[j], r[j + 1]], ux, uz);
    if (d < FLUSH && sin < 0.2) return true;
  }
  return false;
}

/**
 * Corta los muros por donde se pasa. `roads`: vías { p, w, k, tu? } (las que van en túnel no abren nada); `rings`: huellas de
 * edificios, porque un muro metido en una casa, o una tapia pegada a su fachada, ya lo es la fachada. Una calzada nunca se queda con un muro encima; una vía
 * peatonal solo abre hueco si cruza el muro o llega hasta él, no si va pegada a lo largo.
 */
export function cutBarriers({ walls, gates = /** @type {number[][]} */ ([]), roads, rings = [], limit = Infinity }) {
  const segs = roads.filter((r) => !r.tu).flatMap((r) => {
    const out = [];
    for (let i = 0; i + 3 < r.p.length; i += 2) out.push({ s: r.p.slice(i, i + 4), half: r.w / 2, car: CAR.test(r.k) });
    return out;
  });
  const boxes = rings.map((r) => [bboxOf(r), r]);
  const out = [];
  for (const wall of walls) {
    const [x0, z0, x1, z1] = bboxOf(wall.p).map((v, i) => v + (i < 2 ? -12 : 12));
    const near = segs.filter(({ s, half }) => Math.min(s[0], s[2]) - half < x1 && Math.max(s[0], s[2]) + half > x0 && Math.min(s[1], s[3]) - half < z1 && Math.max(s[1], s[3]) + half > z0);
    const homes = boxes.filter(([b]) => b[0] < x1 && b[2] > x0 && b[1] < z1 && b[3] > z0).map(([, r]) => r);
    const doors = gates.filter(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1);
    const bits = pieces(wall.p);
    const open = bits.map(({ x, z, ux, uz }) => Math.abs(x) > limit || Math.abs(z) > limit
      || doors.some((g) => Math.hypot(g[0] - x, g[1] - z) < GATE) || homes.some((r) => pointInRing(x, z, r) || (wall.k === 'w' && flush(x, z, ux, uz, r))));
    for (const { s, half, car } of near) {
      const at = bits.map(({ x, z, ux, uz }) => toSegment(x, z, s, ux, uz));
      at.forEach(([d, sin], i) => {
        if (car && d < half + SPARE) open[i] = true;
        if (car || d > 0.7 || sin < 0.4) return;
        // cruza: se abre todo su ancho a los dos lados del cruce
        for (const way of [-1, 1]) for (let k = i; k >= 0 && k < bits.length && at[k][0] < half + SPARE; k += way) open[k] = true;
      });
    }
    out.push(...runs(bits, open).map((p) => ({ ...wall, p })));
  }
  return out;
}

function pieces(p) {
  const out = [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], len = Math.hypot(dx, dz), n = Math.max(1, Math.round(len / STEP));
    if (len < 0.05) continue;
    for (let k = 0; k < n; k++) out.push({
      x: p[i] + (dx * (k + 0.5)) / n, z: p[i + 1] + (dz * (k + 0.5)) / n, ux: dx / len, uz: dz / len,
      a: [p[i] + (dx * k) / n, p[i + 1] + (dz * k) / n], b: [p[i] + (dx * (k + 1)) / n, p[i + 1] + (dz * (k + 1)) / n], seg: i,
    });
  }
  return out;
}

/** Une los trozos cerrados seguidos en polilíneas, sin puntos de más en los tramos rectos. */
function runs(bits, open) {
  const out = [];
  let p = [], len = 0, seg = -1;
  const close = () => { if (len >= MIN_RUN) out.push(p.map((v) => Math.round(v * 10) / 10)); p = []; len = 0; seg = -1; };
  bits.forEach((q, i) => {
    if (open[i]) return close();
    if (!p.length) p.push(...q.a);
    else if (q.seg === seg) p.length -= 2;
    p.push(...q.b);
    len += Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]);
    seg = q.seg;
  });
  close();
  return out;
}
