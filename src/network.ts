import type { City, Road } from './types';
import { CAR_ROADS, CarriagewayIndex } from './roads';
import { laneLayout, laneOffsets } from './lanes';

/**
 * Grafo de la red viaria construido a partir de las vías de OSM.
 * Los tramos se unen por coordenadas idénticas (OSM comparte nodos en los cruces).
 */
export interface Edge {
  from: number;
  to: number;
  len: number;
  w: number; // ancho de la vía
  oneway: boolean;
  kind: string;
  /** Centro de cada carril, en m a la derecha del eje según se avanza (el primero es el de la derecha). */
  lanes: number[];
  /** Anillo de una glorieta: tiene preferencia sobre quien entra. */
  ring?: boolean;
  /** Aceras por las que se puede andar: 1 la derecha, 2 la izquierda (0: ninguna; sin definir: las dos). */
  sides?: number;
  /** Línea de detención: distancia desde `from`, y su semáforo (sin él es un ceda el paso). */
  stop?: { t: number; sig?: { g: number; f: 0 | 1 } };
}

export class Graph {
  nodes: { x: number; z: number }[] = [];
  out: Edge[][] = [];
  private index = new Map<string, number>();

  node(x: number, z: number) {
    const k = x.toFixed(1) + ',' + z.toFixed(1);
    let i = this.index.get(k);
    if (i === undefined) {
      i = this.nodes.length;
      this.index.set(k, i);
      this.nodes.push({ x, z });
      this.out.push([]);
    }
    return i;
  }

  addRoad(r: Road, directed: boolean) {
    const n = r.p.length / 2;
    let prev = this.node(r.p[0], r.p[1]);
    const layout = laneLayout(r), ahead = directed ? laneOffsets(layout, true) : [0], behind = directed ? laneOffsets(layout, false) : [0];
    for (let i = 1; i < n; i++) {
      const cur = this.node(r.p[i * 2], r.p[i * 2 + 1]);
      if (cur === prev) continue;
      const a = this.nodes[prev], b = this.nodes[cur];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const oneway = directed && r.o !== 0;
      const fwd = !directed || r.o !== -1;
      const back = !directed || r.o !== 1;
      if (fwd) this.out[prev].push({ from: prev, to: cur, len, w: r.w, oneway, kind: r.k, lanes: ahead, ...(r.rb ? { ring: true } : {}) });
      if (back) this.out[cur].push({ from: cur, to: prev, len, w: r.w, oneway, kind: r.k, lanes: behind });
      prev = cur;
    }
  }

  /** Aristas por las que se puede seguir al llegar a `e.to`, evitando el giro de 180° si hay alternativa. */
  next(e: Edge, rnd: number): Edge | null {
    const opts = this.out[e.to];
    if (!opts.length) return null;
    const fwd = opts.filter((o) => o.to !== e.from);
    const list = fwd.length ? fwd : opts;
    return list[Math.floor(rnd * list.length) % list.length];
  }

  /**
   * Arista más cercana a (x, z), con el punto de ella donde cae: `t` (m desde `from`) y `side`, la distancia
   * con signo a su eje (positiva a la izquierda según se avanza). Recorre todas: es para casos puntuales.
   */
  nearestEdge(x: number, z: number): { e: Edge; t: number; side: number } | null {
    let best: { e: Edge; t: number; side: number } | null = null, bestD = Infinity;
    for (const list of this.out) for (const e of list) {
      const a = this.nodes[e.from], b = this.nodes[e.to];
      const dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len;
      const t = Math.max(0, Math.min(e.len, (x - a.x) * dx + (z - a.z) * dz));
      const px = a.x + dx * t, pz = a.z + dz * t;
      const d = (x - px) ** 2 + (z - pz) ** 2;
      if (d < bestD) { bestD = d; best = { e, t, side: (x - px) * -dz + (z - pz) * dx }; }
    }
    return best;
  }

  /** Camino más corto entre dos nodos por el sentido de las calles (A*). Vacío si no lo hay. */
  route(from: number, to: number): number[] {
    const goal = this.nodes[to], est = (i: number) => Math.hypot(this.nodes[i].x - goal.x, this.nodes[i].z - goal.z);
    const cost = new Map([[from, 0]]), prev = new Map<number, number>(), heap: [number, number][] = [[est(from), from]], done = new Set<number>();
    const swap = (i: number, j: number) => { const t = heap[i]; heap[i] = heap[j]; heap[j] = t; };
    while (heap.length) {
      const [, n] = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let m = i;
          for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c;
          if (m === i) break;
          swap(i, m);
          i = m;
        }
      }
      if (n === to) {
        const out = [n];
        for (let p = prev.get(n); p !== undefined; p = prev.get(p)) out.push(p);
        return out.reverse();
      }
      if (done.has(n)) continue;
      done.add(n);
      for (const e of this.out[n]) {
        const c = cost.get(n)! + e.len;
        if (c >= (cost.get(e.to) ?? Infinity)) continue;
        cost.set(e.to, c);
        prev.set(e.to, n);
        heap.push([c + est(e.to), e.to]);
        for (let i = heap.length - 1; i > 0;) { const up = (i - 1) >> 1; if (heap[up][0] <= heap[i][0]) break; swap(i, up); i = up; }
      }
    }
    return [];
  }

  /** Pone las líneas de detención (semáforos y cedas) en las aristas por las que se llega a ellas. */
  addStops(stops: { p: [number, number]; d: [number, number]; g?: number; f?: 0 | 1 }[]) {
    const cell = new Map<string, Edge[]>(), key = (x: number, z: number) => `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
    for (const list of this.out) for (const e of list) {
      const a = this.nodes[e.from], b = this.nodes[e.to], n = Math.ceil(e.len / 20), seen = new Set<string>();
      for (let i = 0; i <= n; i++) {
        const k = key(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n);
        if (seen.has(k)) continue;
        seen.add(k);
        const l = cell.get(k);
        if (l) l.push(e); else cell.set(k, [e]);
      }
    }
    let placed = 0;
    for (const s of stops) {
      let best: { e: Edge; t: number } | null = null, bestD = 2;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of cell.get(key(s.p[0] + i * 40, s.p[1] + j * 40)) ?? []) {
        const a = this.nodes[e.from], b = this.nodes[e.to], dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len;
        if (dx * s.d[0] + dz * s.d[1] < 0.8) continue;
        const t = Math.max(0, Math.min(e.len, (s.p[0] - a.x) * dx + (s.p[1] - a.z) * dz)), d = Math.hypot(a.x + dx * t - s.p[0], a.z + dz * t - s.p[1]);
        if (d < bestD) { bestD = d; best = { e, t }; }
      }
      if (!best) continue;
      best.e.stop = { t: best.t, ...(s.g === undefined ? {} : { sig: { g: s.g, f: s.f ?? 0 } }) };
      placed++;
    }
    return placed;
  }

  /** Aristas al azar ponderadas por longitud, para repartir agentes por toda la red. */
  randomEdges(count: number, rnd: () => number, ring?: { x: number; z: number; r0: number; r1: number }): Edge[] {
    let all = this.out.flat().filter((e) => e.len > 4);
    if (ring) all = all.filter((e) => {
      const a = this.nodes[e.from], b = this.nodes[e.to], d = Math.hypot((a.x + b.x) / 2 - ring.x, (a.z + b.z) / 2 - ring.z);
      return d - e.len / 2 > ring.r0 && d + e.len / 2 < ring.r1;
    });
    if (!all.length) return [];
    const total = all.reduce((s, e) => s + e.len, 0);
    const out: Edge[] = [];
    for (let i = 0; i < count; i++) {
      let t = rnd() * total;
      for (const e of all) { t -= e.len; if (t <= 0) { out.push(e); break; } }
    }
    return out;
  }
}

const DRIVE = new Set([...CAR_ROADS].filter((k) => k !== 'service' && k !== 'living_street'));
const WALK_ONLY = new Set(['pedestrian', 'footway', 'steps', 'path', 'living_street']);

export function buildNetworks(city: City) {
  const drive = new Graph();
  const walk = new Graph();
  for (const r of city.roads) {
    if (r.tu) continue;
    if (DRIVE.has(r.k)) drive.addRoad(r, true);
    if (WALK_ONLY.has(r.k) || (CAR_ROADS.has(r.k) && r.k !== 'service')) walk.addRoad(r, false);
  }
  // en las avenidas de dos calzadas, el lado de la mediana no es acera
  const road = new CarriagewayIndex(city.roads.filter((r) => r.k !== 'service'), 0.3);
  for (const e of walk.out.flat()) {
    if (!CAR_ROADS.has(e.kind)) continue;
    const a = walk.nodes[e.from], b = walk.nodes[e.to], dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len, off = e.w / 2 + 1.6;
    const free = (s: number) => [0.3, 0.5, 0.7].filter((k) => road.hits(a.x + (b.x - a.x) * k - dz * off * s, a.z + (b.z - a.z) * k + dx * off * s)).length < 2;
    e.sides = (free(1) ? 1 : 0) | (free(-1) ? 2 : 0);
  }
  const box = new CarriagewayIndex(city.roads.filter((r) => r.k !== 'service' && !r.b), -0.4);
  drive.addStops([...(city.yields ?? []), ...(city.signals ?? [])].filter((s) => !box.crossed(s.p[0], s.p[1], s.d[0], s.d[1])));
  return { drive, walk };
}
