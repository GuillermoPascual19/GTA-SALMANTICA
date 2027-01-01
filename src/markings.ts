import { segDist2 } from './geometry';
import type { Builder } from './build/builder';
import { laneLayout, PARK_W } from './lanes';
import { CAR_ROADS, CarriagewayIndex } from './roads';
import { SpatialGrid } from './spatialGrid';
import type { Approach, City, Flat, Road } from './types';

/**
 * Marcas viales según la norma española 8.2-IC: ejes y separación de carriles discontinuos, continuos al llegar a un
 * semáforo, líneas de detención, cedas, pasos de cebra, flechas y bandas de aparcamiento. Los pasos, semáforos,
 * carriles y aparcamientos son los de OSM.
 */
const WHITE = '#f1eee6';
const SOLID_BEFORE = 20; // m de línea continua antes de detenerse

/** Línea (continua si gap = 0) paralela al eje, a `off` m a su derecha. `w` es el semiancho. */
export function lineMark(
  b: Builder, p: Flat, y0: number, off: number, dash: number, gap: number, w = 0.15, color = WHITE, deck?: number[],
  skip?: (x: number, z: number) => boolean,
) {
  if (b.mute) return;
  b.absolute = !!deck;
  let carry = 0;
  for (let i = 0; i < p.length - 2; i += 2) {
    const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.01) continue;
    const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
    const rx = -dz, rz = dx; // derecha
    const ya = y0 + (deck ? deck[i / 2] : 0), yb = y0 + (deck ? deck[i / 2 + 1] : 0);
    const cx = rx * off, cz = rz * off;
    const ox = rx * w, oz = rz * w;
    // la línea continua se mira metro a metro para cortarla en los cruces, y se pinta de un tirón lo que queda libre
    const step = gap > 0 ? dash + gap : skip ? Math.min(1, len) : len;
    const bar = (t: number, t1: number) => {
      const ax = x0 + dx * t + cx, az = z0 + dz * t + cz, bx = x0 + dx * t1 + cx, bz = z0 + dz * t1 + cz;
      const y = ya + ((yb - ya) * t) / len, y1 = ya + ((yb - ya) * t1) / len;
      b.tri([ax + ox, y, az + oz], [bx + ox, y1, bz + oz], [ax - ox, y, az - oz], [0, 1, 0], color);
      b.tri([ax - ox, y, az - oz], [bx + ox, y1, bz + oz], [bx - ox, y1, bz - oz], [0, 1, 0], color);
    };
    const free = (t: number, t1: number) => !skip || (!skip(x0 + dx * t + cx, z0 + dz * t + cz) && !skip(x0 + dx * t1 + cx, z0 + dz * t1 + cz));
    let from = -1;
    for (let t = gap > 0 ? carry : 0; t < len - 1e-6; t += step) {
      const t1 = Math.min(len, t + (gap > 0 ? dash : step)), ok = free(t, t1);
      if (gap > 0) { if (ok) bar(t, t1); continue; }
      if (ok && from < 0) from = t;
      if (!ok && from >= 0) { bar(from, t); from = -1; }
      if (ok && t1 >= len - 1e-6) bar(from, len);
    }
    if (gap > 0) carry = (((carry - len) % step) + step) % step;
  }
  b.absolute = false;
}

/** Polígono convexo pintado en el suelo, en metros respecto a un punto: `a` avanza y `r` va a la derecha. */
function paint(b: Builder, y: number, [px, pz]: readonly number[], [ux, uz]: readonly number[], pts: [a: number, r: number][]) {
  const at = ([a, r]: [number, number]) => [px + ux * a - uz * r, y, pz + uz * a + ux * r];
  for (let i = 1; i + 1 < pts.length; i++) {
    const [p, q, s] = [at(pts[0]), at(pts[i]), at(pts[i + 1])];
    const up = (q[2] - p[2]) * (s[0] - p[0]) - (q[0] - p[0]) * (s[2] - p[2]) > 0;
    b.tri(p, up ? q : s, up ? s : q, [0, 1, 0], WHITE);
  }
}
const rect = (a0: number, a1: number, r0: number, r1: number): [number, number][] => [[a0, r0], [a1, r0], [a1, r1], [a0, r1]];

/** Flecha de carril de 5 m: `through`, `left`, `right` y sus combinaciones. */
function arrow(b: Builder, y: number, at: number[], u: number[], turn: string) {
  if (!turn || turn === 'none' || turn.startsWith('merge')) return;
  const left = /left/.test(turn), right = /right/.test(turn), through = /through/.test(turn) || !(left || right);
  paint(b, y, at, u, rect(0, through ? 3.4 : 2.6, -0.08, 0.08));
  if (through) paint(b, y, at, u, [[3.4, -0.32], [5, 0], [3.4, 0.32]]);
  for (const s of [left ? -1 : 0, right ? 1 : 0]) {
    if (!s) continue;
    paint(b, y, at, u, [[1.7, s * 0.06], [2.0, s * 0.06], [2.75, s * 0.5], [2.45, s * 0.5]]);
    paint(b, y, at, u, [[1.95, s * 0.48], [2.6, s * 1.15], [3.25, s * 0.48]]);
  }
}

/** Avanza por la polilínea y llama a `at` cada `step` m con el punto y la dirección. */
export function along(p: Flat, start: number, step: number, at: (x: number, z: number, ux: number, uz: number, s: number) => void) {
  let s = 0, next = start;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    for (; next <= s + len; next += step) {
      const t = (next - s) / len;
      at(p[i] + dx * t, p[i + 1] + dz * t, dx / len, dz / len, next);
    }
    s += len;
  }
}

/** Huecos libres de cruces, pasos y puentes donde pintar o aparcar. */
class Clear {
  private readonly junctions: CarriagewayIndex;
  private readonly across: CarriagewayIndex;
  private readonly points = new SpatialGrid<{ x: number; z: number; r: number }>(20);
  private readonly boxes = new SpatialGrid<{ s: Approach; to: number }>(30);

  constructor(city: City, margin: number, cross: number) {
    this.junctions = new CarriagewayIndex(city.roads.filter((r) => r.k !== 'service' && !r.b), margin);
    for (const c of city.crossings ?? []) this.points.add(c.p[0] - cross, c.p[1] - cross, c.p[0] + cross, c.p[1] + cross, { x: c.p[0], z: c.p[1], r: cross });
    // la calzada que atraviesa se respeta con más holgura que la que solo corre al lado
    this.across = new CarriagewayIndex(city.roads.filter((r) => r.k !== 'service' && !r.b), Math.max(margin, 1.5));
    for (const s of [...(city.signals ?? []), ...(city.yields ?? [])]) {
      const to = this.junctionEnd(s);
      if (to) this.boxes.add(s.p[0] - to - s.w, s.p[1] - to - s.w, s.p[0] + to + s.w, s.p[1] + to + s.w, { s, to });
    }
  }

  /** Metros desde una detención hasta el otro lado del cruce que tiene delante; 0 si solo protege un paso de peatones. */
  private junctionEnd(s: Approach) {
    let to = 0;
    for (let a = 1; a <= (to ? Math.min(40, to + 6) : 20); a++) {
      const mid = [-0.25, 0, 0.25].some((q) => this.across.crossed(s.p[0] + s.d[0] * a - s.d[1] * s.w * q, s.p[1] + s.d[1] * a + s.d[0] * s.w * q, s.d[0], s.d[1]));
      if (mid) to = a;
    }
    return to;
  }

  /** Dentro de un cruce no hay carriles: desde la línea de detención hasta el otro lado. */
  private inBox(x: number, z: number) {
    return (this.boxes.near(x, z) ?? []).some(({ s, to }) => {
      const rx = x - s.p[0], rz = z - s.p[1], a = rx * s.d[0] + rz * s.d[1];
      return a > -0.3 && a < to && Math.abs(rx * s.d[1] - rz * s.d[0]) < s.w / 2 + 0.3;
    });
  }

  crossing(x: number, z: number) { return (this.points.near(x, z) ?? []).some((c) => Math.hypot(c.x - x, c.z - z) < c.r); }
  /** Las vías con el mismo nombre no cuentan como cruce… salvo que atraviesen: las avenidas se cortan a sí mismas en los enlaces. */
  blocked(x: number, z: number, r: Road) {
    if (this.junctions.hits(x, z, r) || this.crossing(x, z) || this.inBox(x, z)) return true;
    let best = Infinity, dx = 1, dz = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const d = segDist2(x, z, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]), l = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      if (d < best && l > 0.01) { best = d; dx = (r.p[i + 2] - r.p[i]) / l; dz = (r.p[i + 3] - r.p[i + 1]) / l; }
    }
    return this.across.crossed(x, z, dx, dz, r);
  }
}

export interface Parked { x: number; z: number; yaw: number }

/** Plazas de aparcamiento en línea de las calles que las tienen en OSM, lejos de cruces y pasos. */
export function parkingSpots(city: City): Parked[] {
  const clear = new Clear(city, 4, 6.5), out: Parked[] = [];
  for (const r of city.roads) {
    if (!r.pk || r.b || r.tu || !CAR_ROADS.has(r.k)) continue;
    const l = laneLayout(r);
    for (const side of [l.parkRight ? 1 : 0, l.parkLeft ? -1 : 0]) {
      if (!side) continue;
      along(r.p, 3, 5.5, (x, z, ux, uz) => {
        const off = side * (r.w / 2 - PARK_W / 2), px = x - uz * off, pz = z + ux * off;
        if ([-2.4, 0, 2.4].some((k) => clear.blocked(px + ux * k, pz + uz * k, r))) return;
        // se aparca en el sentido de la marcha
        const flip = r.o === -1 || (r.o === 0 && side < 0) ? -1 : 1;
        out.push({ x: px, z: pz, yaw: Math.atan2(ux * flip, uz * flip) });
      });
    }
  }
  return out;
}

export function roadMarkings(b: Builder, city: City, y: number, deckOf: (r: Road) => { p: Flat; deck?: number[] }) {
  const clear = new Clear(city, 0.3, 2.9);
  const stops = new SpatialGrid<Approach>(30);
  for (const s of [...(city.signals ?? []), ...(city.yields ?? [])]) stops.add(s.p[0] - 24, s.p[1] - 24, s.p[0] + 24, s.p[1] + 24, s);
  /** true en los últimos metros antes de un semáforo o un ceda de esa misma calzada. */
  const nearStop = (x: number, z: number) => (stops.near(x, z) ?? []).some((s) => {
    const a = (s.p[0] - x) * s.d[0] + (s.p[1] - z) * s.d[1], q = Math.abs((s.p[0] - x) * s.d[1] - (s.p[1] - z) * s.d[0]);
    return a > -0.5 && a < SOLID_BEFORE && q < s.w / 2;
  });

  for (const r of city.roads) {
    if (r.tu || !CAR_ROADS.has(r.k) || r.k === 'service' || r.k === 'living_street' || r.s === 'a' || r.s === 'l') continue;
    const { p, deck } = deckOf(r), l = laneLayout(r);
    const skip = (x: number, z: number) => clear.blocked(x, z, r);
    /** Línea que se vuelve continua al acercarse a la detención. */
    const mixed = (off: number, dash: number, gap: number, half: number) => {
      lineMark(b, p, y, off, dash, gap, half, WHITE, deck, (x, z) => skip(x, z) || nearStop(x, z));
      lineMark(b, p, y, off, 1, 0, half, WHITE, deck, (x, z) => skip(x, z) || !nearStop(x, z));
    };
    if (l.axis !== null && (r.k !== 'residential' || r.ln)) {
      if (l.fwd + l.back >= 4) for (const s of [-0.12, 0.12]) lineMark(b, p, y, l.axis + s, 1, 0, 0.05, WHITE, deck, skip);
      else mixed(l.axis, 2, 4, 0.05);
    }
    for (let i = 1; i < l.fwd + l.back; i++) {
      const off = l.left + i * l.lw;
      if (l.axis === null || Math.abs(off - l.axis) > 0.1) mixed(off, 2, 5.5, 0.05);
    }
    // el borde solo se pinta en las vías rápidas: en la calle ya está el bordillo
    if (/^(motorway|trunk)/.test(r.k)) for (const off of [l.left + 0.25, l.right - 0.25]) lineMark(b, p, y, off, 1, 0, 0.075, WHITE, deck, skip);
    if (deck) continue;
    for (const side of [l.parkRight ? 1 : 0, l.parkLeft ? -1 : 0]) {
      if (!side) continue;
      const inner = side * (r.w / 2 - PARK_W);
      lineMark(b, p, y, inner, 1, 0, 0.05, WHITE, undefined, skip);
      along(p, 0.25, 5.5, (x, z, ux, uz) => {
        const at = [x - uz * inner, z + ux * inner];
        if (!skip(at[0], at[1])) paint(b, y, at, [ux, uz], side > 0 ? rect(-0.05, 0.05, 0, PARK_W) : rect(-0.05, 0.05, -PARK_W, 0));
      });
    }
    // flechas de los carriles que las tienen en OSM
    const turns = r.o === 1 ? r.tl?.split('|') : undefined;
    let total = 0;
    for (let i = 0; i + 3 < p.length; i += 2) total += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (turns?.length === l.fwd) for (const before of [13, 38]) {
      if (total < before + 4) continue;
      along(p, total - before, Infinity, (x, z, ux, uz) => turns.forEach((t, i) => {
        const off = l.left + (i + 0.5) * l.lw, at = [x - uz * off, z + ux * off];
        if (!skip(at[0], at[1])) arrow(b, y, at, [ux, uz], t);
      }));
    }
  }

  const bridges = new CarriagewayIndex(city.roads.filter((r) => r.b), 0);
  const paved = new CarriagewayIndex(city.roads.filter((r) => r.k !== 'service' && !r.b), -0.4);
  for (const c of city.crossings ?? []) {
    if (bridges.hits(c.p[0], c.p[1])) continue;
    const n = Math.floor((c.w - 0.3) / 1), first = -(n - 0.5) / 2 - 0.25 + 0.25;
    for (let i = 0; i < n; i++) paint(b, y + 0.004, c.p, c.u, rect(-2, 2, first + i - 0.25, first + i + 0.25));
  }
  const half = (s: Approach): [number, number] => (s.o ? [-s.w / 2 + 0.3, s.w / 2 - 0.3] : [0.15, s.w / 2 - 0.3]);
  for (const s of city.signals ?? []) {
    if (bridges.hits(s.p[0], s.p[1]) || !paved.hits(s.p[0], s.p[1]) || paved.crossed(s.p[0], s.p[1], s.d[0], s.d[1])) continue;
    // si el semáforo está pegado al paso, la línea se retranquea para no pisarlo
    const back = clear.crossing(s.p[0], s.p[1]) ? 3.2 : 0;
    paint(b, y + 0.002, s.p, s.d, rect(-0.4 - back, -back, ...half(s)));
  }
  for (const s of city.yields ?? []) {
    if (bridges.hits(s.p[0], s.p[1]) || paved.crossed(s.p[0], s.p[1], s.d[0], s.d[1])) continue;
    const [r0, r1] = half(s), mid = (r0 + r1) / 2;
    for (let r = r0; r + 0.4 <= r1; r += 0.8) paint(b, y, s.p, s.d, rect(-0.4, 0, r, r + 0.4));
    for (const [a, z] of [[0, 1], [1, 2], [2, 0]]) { // triángulo hueco con el vértice hacia el conductor
      const T: [number, number][] = [[-5.6, mid], [-2.4, mid - 0.6], [-2.4, mid + 0.6]], I: [number, number][] = [[-4.4, mid], [-2.7, mid - 0.36], [-2.7, mid + 0.36]];
      paint(b, y, s.p, s.d, [T[a], T[z], I[z], I[a]]);
    }
  }
}
