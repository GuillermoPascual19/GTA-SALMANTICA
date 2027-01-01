import { pointInRing } from './geometry';
import type { City, Flat, Road } from './types';
import { CAR_ROADS, CarriagewayIndex } from './roads';
import { laneLayout, laneOffsets } from './lanes';
import { SpatialGrid } from './spatialGrid';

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
  /** Paso de peatones con semáforo: el de los coches que cruza. */
  sig?: { g: number; f: 0 | 1 };
  /** Aceras por las que se puede andar: 1 la derecha, 2 la izquierda (0: ninguna; sin definir: las dos). */
  sides?: number;
  /** Líneas de detención, por orden: distancia desde `from`, y su semáforo (sin él es un ceda el paso). */
  stops?: { t: number; sig?: { g: number; f: 0 | 1 } }[];
  /** Glorieta de la que forma parte: metros que mide y coches que caben sin bloquearla. */
  ring?: Ring;
  /** Metros que se desplazan sus carriles a la derecha al principio y al final (ver `splitLanes`). */
  shift?: [number, number];
  /** Resaltos: distancia desde `from`. */
  humps?: number[];
}

/** Coseno a partir del cual dos calzadas que salen del mismo punto son los dos sentidos de una calle. */
export const SPLIT = 0.8;
/** Hueco mínimo entre los centros de dos carriles contrarios (m). */
const PASS = 2.2;
export interface Ring { len: number; cap: number }
const RING_ROOM = 12; // m de anillo por coche: con menos sitio se estorban al salir; con más, se hace cola fuera sin motivo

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
      if (fwd) this.out[prev].push({ from: prev, to: cur, len, w: r.w, oneway, kind: r.k, lanes: ahead, ...(r.rb ? { ring: { len: 0, cap: 0 } } : {}) });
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
      const l = (best.e.stops ??= []);
      l.push({ t: best.t, ...(s.g === undefined ? {} : { sig: { g: s.g, f: s.f ?? 0 } }) });
      l.sort((a, b) => a.t - b.t);
      placed++;
    }
    return placed;
  }

  /** Aristas al azar ponderadas por longitud, para repartir agentes por toda la red. */
  randomEdges(count: number, rnd: () => number, ring?: { x: number; z: number; r0: number; r1: number }): Edge[] {
    const all: Edge[] = [];
    for (const l of this.out) for (const e of l) {
      if (e.len <= 4) continue;
      if (ring) {
        const a = this.nodes[e.from], b = this.nodes[e.to], dx = (a.x + b.x) / 2 - ring.x, dz = (a.z + b.z) / 2 - ring.z, half = e.len / 2;
        const d2 = dx * dx + dz * dz;
        if (d2 >= (ring.r1 - half) ** 2 || half >= ring.r1 || d2 <= (ring.r0 + half) ** 2) continue;
      }
      all.push(e);
    }
    if (!all.length) return [];
    const upTo = new Float64Array(all.length);
    let total = 0;
    all.forEach((e, i) => { upTo[i] = total += e.len; });
    return Array.from({ length: count }, () => {
      const t = rnd() * total;
      let lo = 0, hi = all.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (upTo[m] < t) lo = m + 1; else hi = m; }
      return all[lo];
    });
  }

  /**
   * Reconoce las plazas por las que se circula en redondo aunque OSM no las tenga como glorieta (la plaza de España). Sin
   * eso entraban en ella más coches de los que caben y se bloqueaban unos a otros. Son calzadas de un sentido que se
   * cierran girando siempre a la izquierda y sin esquinas: así no se confunden con una manzana.
   */
  findRings() {
    const unit = (e: Edge) => { const a = this.nodes[e.from], b = this.nodes[e.to]; return [(b.x - a.x) / e.len, (b.z - a.z) / e.len] as const; };
    const left = (e: Edge, o: Edge) => { const [ax, az] = unit(e), [bx, bz] = unit(o); return Math.atan2(az * bx - ax * bz, ax * bx + az * bz); };
    for (const first of this.out.flat()) {
      if (!first.oneway || first.ring) continue;
      const loop = [first];
      let len = first.len, turn = 0;
      for (let e = first; len < 260;) {
        let next: Edge | null = null, best = -Infinity;
        for (const o of this.out[e.to]) { const a = left(e, o); if (o.oneway && a > best && a < 1.1) { best = a; next = o; } }
        if (!next || best < -0.5) break;
        turn += best;
        if (next === first) {
          // redonda de verdad: un círculo encierra 0,08 veces el cuadrado de su contorno
          let area = 0;
          for (const o of loop) { const a = this.nodes[o.from], b = this.nodes[o.to]; area += (a.x * b.z - b.x * a.z) / 2; }
          if (len > 50 && turn > 6 && Math.abs(area) / len ** 2 > 0.055) for (const o of loop) o.ring = { len: 0, cap: 0 };
          break;
        }
        if (loop.includes(next)) break;
        loop.push(next);
        len += next.len;
        e = next;
      }
    }
  }

  /** Une los tramos de cada glorieta en un mismo anillo. */
  joinRings() {
    const seen = new Set<Edge>(), ringed = this.out.flat().filter((e) => e.ring);
    for (const first of ringed) {
      if (seen.has(first)) continue;
      const ring: Ring = { len: 0, cap: 0 }, part = [first];
      seen.add(first);
      for (const e of part) {
        ring.len += e.len;
        e.ring = ring;
        for (const o of ringed) if (!seen.has(o) && (o.from === e.to || o.to === e.from)) { seen.add(o); part.push(o); }
      }
      ring.cap = Math.max(2, Math.floor(ring.len / RING_ROOM));
    }
  }

  /** Apunta los resaltos en las aristas (en los dos sentidos) que pasan por ellos. */
  addHumps(humps: readonly { p: [number, number] }[]) {
    for (const h of humps) for (const e of this.out.flat()) {
      const a = this.nodes[e.from], b = this.nodes[e.to];
      if (Math.abs((a.x + b.x) / 2 - h.p[0]) > e.len / 2 + 2 || Math.abs((a.z + b.z) / 2 - h.p[1]) > e.len / 2 + 2) continue;
      const dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len, t = (h.p[0] - a.x) * dx + (h.p[1] - a.z) * dz;
      if (t < -0.01 || t >= e.len - 0.01 || Math.abs((h.p[0] - a.x) * -dz + (h.p[1] - a.z) * dx) > 1) continue;
      (e.humps ??= []).push(Math.max(0, t));
    }
  }

  /** Metros de carril que hay a menos de `r` m de un punto: cuántos coches caben sin atascarse. */
  laneLength(x: number, z: number, r: number) {
    let m = 0;
    for (const l of this.out) for (const e of l) {
      const a = this.nodes[e.from], b = this.nodes[e.to];
      if (((a.x + b.x) / 2 - x) ** 2 + ((a.z + b.z) / 2 - z) ** 2 < r * r) m += e.len * Math.max(1, e.lanes.length);
    }
    return m;
  }

  /**
   * Aparta a la derecha los carriles de las calzadas de un sentido que se pisan con los de la contraria: OSM saca las dos del
   * mismo punto donde la calle se divide, y a veces las dibuja más juntas de lo que ocupan.
   */
  splitLanes() {
    const edges = this.out.flat().filter((e) => e.oneway && !e.ring), grid = new SpatialGrid<Edge>(20);
    const unit = (e: Edge) => { const a = this.nodes[e.from], b = this.nodes[e.to]; return [(b.x - a.x) / e.len, (b.z - a.z) / e.len] as const; };
    for (const e of edges) { const a = this.nodes[e.from], b = this.nodes[e.to]; grid.add(Math.min(a.x, b.x) - 10, Math.min(a.z, b.z) - 10, Math.max(a.x, b.x) + 10, Math.max(a.z, b.z) + 10, e); }
    for (const e of edges) {
      const [ux, uz] = unit(e), mine = Math.min(...e.lanes), s: [number, number] = [0, 0];
      for (const end of [0, 1]) {
        const p = this.nodes[end ? e.to : e.from];
        for (const o of grid.near(p.x, p.z) ?? []) {
          const [vx, vz] = unit(o), a = this.nodes[o.from], t = (p.x - a.x) * vx + (p.z - a.z) * vz;
          if (ux * vx + uz * vz > -SPLIT || t < -1 || t > o.len + 1) continue;
          if (o.from === e.to || o.to === e.from) this.split.add(end ? e.to : e.from);
          // cuánto queda la otra a mi izquierda, y el hueco entre los dos carriles más cercanos
          const gap = (a.x + vx * t - p.x) * uz - (a.z + vz * t - p.z) * ux + mine + Math.min(...o.lanes);
          if (gap > -3) s[end] = Math.max(s[end], Math.min(2.5, (PASS - gap) / 2));
        }
      }
      if (s[0] || s[1]) e.shift = s;
    }
    // sin saltos: vuelven a su sitio poco a poco, también al cambiar de tramo
    for (let n = 0; n < 6; n++) for (const e of edges) {
      const s = e.shift ?? [0, 0], on = this.out[e.to].filter((o) => o.oneway && !o.ring), from = this.into(e.from).filter((o) => o.oneway && !o.ring);
      const before = from.length === 1 && this.out[e.from].length === 1 ? from[0].shift?.[1] ?? 0 : 0, after = on.length === 1 && this.into(e.to).length === 1 ? on[0].shift?.[0] ?? 0 : 0;
      const k = e.len * 0.12, a = Math.max(s[0], before, s[1] - k), b = Math.max(s[1], after, s[0] - k);
      if (a > 0.02 || b > 0.02) e.shift = [a, b];
    }
  }
  private readonly split = new Set<number>();
  /** ¿Se divide ahí la calle en dos calzadas? */
  splits(n: number) { return this.split.has(n); }

  /** Aristas por las que se llega a un nodo. Se calcula una vez, con la red ya hecha. */
  into(n: number): readonly Edge[] {
    if (!this.arrivals) {
      this.arrivals = this.nodes.map(() => []);
      for (const l of this.out) for (const e of l) this.arrivals[e.to].push(e);
    }
    return this.arrivals[n];
  }
  private arrivals: Edge[][] | null = null;

  /** true si en el nodo se juntan más de dos calles. Se calcula una vez, con la red ya hecha. */
  isJunction(n: number) {
    if (!this.junction) {
      const near = this.nodes.map(() => new Set<number>());
      for (const l of this.out) for (const e of l) { near[e.from].add(e.to); near[e.to].add(e.from); }
      this.junction = near.map((s) => s.size > 2);
    }
    return this.junction[n];
  }
  private junction: boolean[] | null = null;

  /** true si por esa arista solo se puede acabar dando media vuelta. Se calcula una vez, con la red ya hecha. */
  deadEnd(e: Edge) {
    if (!this.dead) {
      const dead = this.dead = new Set<Edge>(), all = this.out.flat();
      for (let more = true; more;) {
        more = false;
        for (const q of all) if (!dead.has(q) && this.out[q.to].every((o) => o.to === q.from || dead.has(o))) { dead.add(q); more = true; }
      }
    }
    return this.dead.has(e);
  }
  private dead: Set<Edge> | null = null;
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
  drive.findRings();
  drive.joinRings();
  drive.splitLanes();
  drive.addHumps(city.humps ?? []);
  return { drive, walk, paths: buildPaths(city) };
}

const PATH_W = 1.8; // ancho útil de acera
const ZEBRA_REACH = 14; // m: hasta dónde se busca acera desde el extremo de un paso

/**
 * Por dónde andan los peatones: una línea por cada acera, las calles peatonales y los pasos de cebra que las unen. Nada
 * de esta red pisa una calzada salvo los pasos (aristas `cebra`), así que quien la recorre tampoco.
 */
export function buildPaths(city: City): Graph {
  const g = new Graph(), roads = city.roads.filter((r) => !r.tu && !r.b);
  // en las calles de convivencia el peatón va por donde quiere: no cuentan como calzada
  const street = roads.filter((r) => DRIVE.has(r.k)), road = new CarriagewayIndex(street, 0.15);
  const walls = new SpatialGrid<Flat>(40);
  for (const b of city.buildings) if (!(b.m > 2)) walls.addRing(b.r, b.r);
  const free = (x: number, z: number) => !road.hits(x, z) && !(walls.near(x, z) ?? []).some((r) => pointInRing(x, z, r));
  /** ¿Se puede ir en línea recta sin pisar la calzada ni entrar en un edificio? */
  const open = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.7));
    for (let i = 0; i <= n; i++) if (!free(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
    return true;
  };
  const link = (a: number, b: number, w: number, kind: string, sig?: Edge['sig']) => {
    if (a === b || g.out[a].some((e) => e.to === b)) return;
    const p = g.nodes[a], q = g.nodes[b], len = Math.hypot(q.x - p.x, q.z - p.z);
    if (len < 0.05) return;
    const extra = sig ? { sig } : {};
    g.out[a].push({ from: a, to: b, len, w, oneway: false, kind, lanes: [0], ...extra });
    g.out[b].push({ from: b, to: a, len, w, oneway: false, kind, lanes: [0], ...extra });
  };
  const near = new SpatialGrid<number>(ZEBRA_REACH);
  const ends: number[] = [];
  /** Traza una línea paralela a la vía y la corta donde deja de estar libre. */
  const trace = (r: Road, off: number, w: number, kind: string) => {
    let prev = -1, last = -1;
    const close = () => { if (prev >= 0) ends.push(prev); prev = -1; };
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], az = r.p[i + 1], dx = r.p[i + 2] - ax, dz = r.p[i + 3] - az, len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const n = Math.max(1, Math.round(len / 8)), ox = (-dz / len) * off, oz = (dx / len) * off;
      for (let k = 0; k <= n; k++) {
        const x = ax + (dx * k) / n + ox, z = az + (dz * k) / n + oz;
        if (!free(x, z)) { close(); continue; }
        const id = g.node(x, z), p = prev >= 0 ? g.nodes[prev] : null;
        if (id === last && prev === id) continue;
        if (p && !open(p.x, p.z, x, z)) close();
        if (prev >= 0) link(prev, id, w, kind); else ends.push(id);
        near.add(x, z, x, z, id);
        prev = last = id;
      }
    }
    close();
  };
  for (const r of street) for (const s of [1, -1]) trace(r, s * (r.w / 2 + 1.5), PATH_W, 'acera');
  for (const r of roads) if (WALK_ONLY.has(r.k)) trace(r, 0, r.w, r.k);
  /** Nodos a menos de `m` metros, del más cercano al más lejano. */
  const around = (x: number, z: number, m: number) => {
    const out: { id: number; d: number }[] = [], seen = new Set<number>(), i0 = near.index(x), j0 = near.index(z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const id of near.at(i0 + i, j0 + j) ?? []) {
      const d = Math.hypot(g.nodes[id].x - x, g.nodes[id].z - z);
      if (d <= m && !seen.has(id)) { seen.add(id); out.push({ id, d }); }
    }
    return out.sort((a, b) => a.d - b.d);
  };
  // esquinas: el final de cada acera se une con las que siguen
  for (const id of ends) {
    const p = g.nodes[id];
    let n = 0;
    for (const o of around(p.x, p.z, 7)) {
      if (o.id === id || n >= 3) continue;
      const q = g.nodes[o.id];
      if (g.out[id].some((e) => e.to === o.id) || !open(p.x, p.z, q.x, q.z)) continue;
      link(id, o.id, PATH_W, 'acera');
      n++;
    }
  }
  // pasos de peatones: de bordillo a bordillo, y de ahí a la acera
  const lights = city.signals ?? [];
  for (const c of city.crossings ?? []) {
    let sig: Edge['sig'];
    if (c.s) {
      let best = 30;
      for (const s of lights) {
        const d = Math.hypot(s.p[0] - c.p[0], s.p[1] - c.p[1]);
        if (d < best && Math.abs(s.d[0] * c.u[0] + s.d[1] * c.u[1]) > 0.7) { best = d; sig = { g: s.g, f: s.f }; }
      }
    }
    const side = [1, -1].map((k) => {
      // el bordillo: el primer punto libre desde el centro del paso
      for (let d = c.w / 2 + 0.4; d < c.w / 2 + 3; d += 0.4) {
        const x = c.p[0] - c.u[1] * d * k, z = c.p[1] + c.u[0] * d * k;
        if (!free(x, z)) continue;
        const to = around(x, z, ZEBRA_REACH - 2).filter((o) => open(x, z, g.nodes[o.id].x, g.nodes[o.id].z)).slice(0, 2);
        return to.length ? { x, z, to } : null;
      }
      return null;
    });
    const [a, b] = side;
    if (!a || !b) continue;
    const ia = g.node(a.x, a.z), ib = g.node(b.x, b.z);
    link(ia, ib, 3, 'cebra', sig);
    for (const [i, s] of [[ia, a], [ib, b]] as const) for (const o of s.to) link(i, o.id, PATH_W, 'acera');
  }
  // los trozos sueltos (una isleta, un portal) se quitan: quien naciera ahí daría vueltas en el sitio
  const seen = new Uint8Array(g.nodes.length);
  for (let i = 0; i < seen.length; i++) {
    if (seen[i]) continue;
    const part = [i];
    let m = 0;
    seen[i] = 1;
    for (let k = 0; k < part.length; k++) for (const e of g.out[part[k]]) { m += e.len / 2; if (!seen[e.to]) { seen[e.to] = 1; part.push(e.to); } }
    if (m < 60) for (const n of part) g.out[n] = [];
  }
  return g;
}
