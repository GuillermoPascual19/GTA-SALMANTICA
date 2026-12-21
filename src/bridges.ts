import { groundY } from './terrain';
import type { Flat, Road } from './types';

/**
 * Tableros de los puentes: a qué altura absoluta va cada vértice.
 *
 * El relieve (MDT del IGN) da el cauce bajo un puente, no el tablero, así que la altura se reconstruye:
 *  - los puentes de OSM suelen venir troceados en varias vías (calzada, aceras, tramos con distinto `layer`);
 *    se unen en un grafo y solo sus extremos libres, los que tocan tierra, son estribos;
 *  - el tablero es la interpolación (por distancia a lo largo del puente) del suelo de esos estribos, así un
 *    tramo que termina en mitad del río no se hunde hasta el cauce;
 *  - si el LiDAR del IGN midió el tablero (`dk`, ver scripts/bridge-heights.mjs), esa es la altura buscada;
 *    si no, la recta entre estribos más `lift` metros;
 *  - en los dos casos se llega a esa altura en rampa desde cada estribo: el tablero arranca a ras de la calle
 *    y se puede entrar andando o en coche, en vez de pasar por debajo y cruzar el río por el cauce.
 */

/** Longitud de la rampa de acceso desde cada estribo (m). */
export const BRIDGE_RAMP = 10;
/** Pendiente máxima de la rampa (12 %, la de una rampa de garaje): si el tablero medido queda alto, la rampa se alarga. */
const MAX_GRADE = 0.12;
/** Separación máxima entre vértices del tablero (m): la rampa necesita vértices para notarse. */
const STEP = 3;

export interface Deck {
  /** Polilínea del puente con vértices intermedios añadidos. */
  p: Flat;
  /** Altura absoluta del tablero en cada vértice de `p`. */
  deck: number[];
}

/** Añade vértices para que ningún tramo mida más de `step` m. */
export function densify(p: Flat, step = STEP): Flat {
  const out: Flat = [p[0], p[1]];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let j = 1; j <= k; j++) out.push(ax + ((bx - ax) * j) / k, az + ((bz - az) * j) / k);
  }
  return out;
}

const smooth = (t: number) => {
  const s = Math.min(1, Math.max(0, t));
  return s * s * (3 - 2 * s);
};

/** Distancias por el grafo desde `src` (Dijkstra simple: cada puente tiene pocos cientos de vértices). */
function distances(src: number, adj: { to: number; w: number }[][], comp: number[]): Map<number, number> {
  const d = new Map<number, number>(comp.map((n) => [n, Infinity]));
  const done = new Set<number>();
  d.set(src, 0);
  for (;;) {
    let u = -1, best = Infinity;
    for (const n of comp) {
      const dn = d.get(n)!;
      if (!done.has(n) && dn < best) { best = dn; u = n; }
    }
    if (u < 0) return d;
    done.add(u);
    for (const e of adj[u]) if (best + e.w < d.get(e.to)!) d.set(e.to, best + e.w);
  }
}

/** Altura medida (`dk`) a una distancia `s` del inicio de una vía de longitud `L`. */
function measuredAt(dk: number[], s: number, L: number): number {
  if (dk.length === 1 || L <= 0) return dk[0];
  const f = Math.min(dk.length - 1, Math.max(0, (s / L) * (dk.length - 1)));
  const i = Math.min(dk.length - 2, Math.floor(f));
  return dk[i] + (dk[i + 1] - dk[i]) * (f - i);
}

/**
 * Tablero de cada puente (vías con `b` y sin `tu`). `lift` es cuánto queda el tablero por encima de la
 * recta entre estribos lejos de ellos cuando no hay medida; `measured` = false ignora `dk` (sin relieve las
 * alturas medidas, referidas a la Plaza Mayor, no casan con un suelo plano). `ground` se cambia en las pruebas.
 */
export function bridgeDecks(
  roads: readonly Road[], lift: number, measured = true, ground: (x: number, z: number) => number = groundY,
): Map<Road, Deck> {
  const list = roads.filter((r) => r.b && !r.tu && r.p.length >= 4);
  const ids = new Map<string, number>();
  const xs: number[] = [], zs: number[] = [];
  const adj: { to: number; w: number }[][] = [];
  const node = (x: number, z: number) => {
    const k = Math.round(x * 10) + ',' + Math.round(z * 10);
    let id = ids.get(k);
    if (id === undefined) {
      id = xs.length;
      ids.set(k, id);
      xs.push(x); zs.push(z); adj.push([]);
    }
    return id;
  };
  const target = new Map<number, number[]>(); // altura medida que quiere cada vértice
  const roadNodes = list.map((r) => {
    const p = densify(r.p);
    const n: number[] = [];
    for (let i = 0; i < p.length; i += 2) n.push(node(p[i], p[i + 1]));
    if (measured && r.dk?.length) {
      const acc = [0];
      for (let i = 1; i < n.length; i++) acc.push(acc[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
      const L = acc[acc.length - 1];
      n.forEach((u, i) => {
        let l = target.get(u);
        if (!l) target.set(u, (l = []));
        l.push(measuredAt(r.dk!, acc[i], L));
      });
    }
    for (let i = 1; i < n.length; i++) {
      const a = n[i - 1], b = n[i];
      if (a === b) continue;
      const w = Math.hypot(xs[a] - xs[b], zs[a] - zs[b]);
      adj[a].push({ to: b, w });
      adj[b].push({ to: a, w });
    }
    return { r, p, n };
  });

  const height = new Float64Array(xs.length);
  const seen = new Uint8Array(xs.length);
  const degree = (u: number) => new Set(adj[u].map((e) => e.to)).size;
  for (let s = 0; s < xs.length; s++) {
    if (seen[s]) continue;
    // componente conexa: un puente con todas sus vías
    const comp: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const u = stack.pop()!;
      comp.push(u);
      for (const e of adj[u]) if (!seen[e.to]) { seen[e.to] = 1; stack.push(e.to); }
    }
    let anchors = comp.filter((u) => degree(u) <= 1);
    if (anchors.length === 0) anchors = [comp[0]]; // un anillo cerrado: caso raro, basta con un estribo
    const dist = anchors.map((a) => distances(a, adj, comp));
    const hA = anchors.map((a) => ground(xs[a], zs[a]));
    for (const u of comp) {
      let wsum = 0, hsum = 0, dmin = Infinity, exact = NaN;
      for (let i = 0; i < anchors.length; i++) {
        const d = dist[i].get(u)!;
        if (!Number.isFinite(d)) continue;
        dmin = Math.min(dmin, d);
        if (d < 1e-6) { exact = hA[i]; continue; }
        wsum += 1 / d;
        hsum += hA[i] / d;
      }
      // con dos estribos, pesar por 1/d es justo la recta entre ellos; con más, una media suave
      const base = Number.isNaN(exact) ? hsum / wsum : exact;
      const t = target.get(u);
      if (t) {
        // altura del LiDAR, a la que se llega en rampa desde el estribo sin pasar del 12 %
        const want = t.reduce((a, b) => a + b, 0) / t.length - base;
        height[u] = base + want * smooth(dmin / Math.max(BRIDGE_RAMP, (Math.abs(want) / MAX_GRADE) * 1.5));
      } else {
        height[u] = base + lift * smooth(dmin / BRIDGE_RAMP);
      }
    }
  }

  const out = new Map<Road, Deck>();
  for (const { r, p, n } of roadNodes) out.set(r, { p, deck: n.map((u) => height[u]) });
  return out;
}
