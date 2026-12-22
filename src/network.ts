import type { City, Road } from './types';
import { CAR_ROADS } from './roads';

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
    for (let i = 1; i < n; i++) {
      const cur = this.node(r.p[i * 2], r.p[i * 2 + 1]);
      if (cur === prev) continue;
      const a = this.nodes[prev], b = this.nodes[cur];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const oneway = directed && r.o !== 0;
      const fwd = !directed || r.o !== -1;
      const back = !directed || r.o !== 1;
      if (fwd) this.out[prev].push({ from: prev, to: cur, len, w: r.w, oneway, kind: r.k });
      if (back) this.out[cur].push({ from: cur, to: prev, len, w: r.w, oneway, kind: r.k });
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

  /** Aristas al azar ponderadas por longitud, para repartir agentes por toda la red. */
  randomEdges(count: number, rnd: () => number): Edge[] {
    const all = this.out.flat().filter((e) => e.len > 4);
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
  return { drive, walk };
}
