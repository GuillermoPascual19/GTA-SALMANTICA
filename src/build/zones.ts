import { ringBounds } from '../geometry';
import { SpatialGrid } from '../spatialGrid';
import { tileKey } from '../tiling';
import type { Solid } from './site';

/**
 * Reparto de los edificios en zonas, para construirlas en varios hilos y poder jugar en cuanto está la primera. Cada zona
 * son baldosas enteras, así que partir la ciudad no añade llamadas de dibujo.
 */
export interface Zone {
  /** Edificios de la zona (ver `keyOf`) y los de otras que están pegados a ella. */
  owns: ReadonlySet<number>;
  near: ReadonlySet<number>;
  /** Baldosas de la zona (ver `tileKey`) y su centro. */
  tiles: ReadonlySet<number>;
  at: [number, number];
}

/** Las partes de un mismo edificio del Catastro comparten número. */
export const keyOf = (s: Solid, idx: number) => s.bd.g ?? idx;

/** Lo que mira un negocio a su alrededor para elegir fachada (DEEP en shops.ts), con margen. */
const HALO = 50;
/** Parte de la ciudad en la zona de partida; las demás, en dos anillos de tantas porciones. */
const FIRST = 0.14, RINGS: [until: number, slices: number][] = [[0.5, 3], [1, 4]];

/** Zonas de la más cercana a (x, z) a la más lejana. Es siempre el mismo reparto: cada hilo lo calcula por su cuenta. */
export function splitZones(solids: readonly Solid[], x: number, z: number, side: number): Zone[] {
  interface Tile { key: number; keys: Set<number>; cost: number; x: number; z: number }
  const tiles = new Map<number, Tile>(), home = new Map<number, Tile>();
  let total = 0;
  solids.forEach((s, i) => {
    const k = keyOf(s, i), b = ringBounds(s.outer), cost = s.outer.length * (s.eave - s.y0 + 3);
    let t = home.get(k);
    if (!t) {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, key = tileKey(cx, cz, side);
      t = tiles.get(key);
      if (!t) tiles.set(key, t = { key, keys: new Set(), cost: 0, x: (Math.floor(cx / side) + 0.5) * side, z: (Math.floor(cz / side) + 0.5) * side });
      home.set(k, t);
      t.keys.add(k);
    }
    t.cost += cost;
    total += cost;
  });
  const far = (t: Tile) => Math.hypot(t.x - x, t.z - z);
  const order = [...tiles.values()].sort((a, b) => far(a) - far(b) || a.key - b.key), groups: Tile[][] = [];
  let sum = 0;
  const take = (until: number) => { const out: Tile[] = []; while (order.length && (sum < until * total || until >= 1)) { const t = order.shift()!; sum += t.cost; out.push(t); } return out; };
  groups.push(take(FIRST));
  for (const [until, slices] of RINGS) {
    const ring = take(until).sort((a, b) => Math.atan2(a.x - x, a.z - z) - Math.atan2(b.x - x, b.z - z)), share = ring.reduce((s, t) => s + t.cost, 0) / slices;
    for (let n = 0, acc = 0; n < slices; n++) {
      const part: Tile[] = [];
      while (ring.length && (acc < share * (n + 1) - 1e-6 || n === slices - 1)) { const t = ring.shift()!; acc += t.cost; part.push(t); }
      groups.push(part);
    }
  }
  const grid = new SpatialGrid<number>(60);
  solids.forEach((s, i) => { const b = ringBounds(s.outer); grid.add(b.x0, b.z0, b.x1, b.z1, i); });
  return groups.filter((g) => g.length).map((g) => {
    const owns = new Set(g.flatMap((t) => [...t.keys])), near = new Set<number>();
    solids.forEach((s, i) => {
      if (!owns.has(keyOf(s, i))) return;
      const b = ringBounds(s.outer);
      for (let cx = grid.index(b.x0 - HALO); cx <= grid.index(b.x1 + HALO); cx++) for (let cz = grid.index(b.z0 - HALO); cz <= grid.index(b.z1 + HALO); cz++) {
        for (const j of grid.at(cx, cz) ?? []) { const k = keyOf(solids[j], j); if (!owns.has(k)) near.add(k); }
      }
    });
    const n = g.length;
    return { owns, near, tiles: new Set(g.map((t) => t.key)), at: [g.reduce((s, t) => s + t.x, 0) / n, g.reduce((s, t) => s + t.z, 0) / n] };
  });
}
