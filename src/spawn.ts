import { pointInRing } from './city';
import type { Edge, Graph } from './network';
import type { City } from './types';

export interface SpawnPoint {
  x: number;
  z: number;
  /** Dirección de la calle (solo para coches). */
  yaw: number;
}

/** Rejilla uniforme genérica para búsquedas espaciales rápidas sin recorrer toda la ciudad. */
class Grid<T> {
  private cells = new Map<number, T[]>();
  constructor(readonly cell: number) {}
  // clave numérica (sin strings ni asignaciones por consulta); válida para ±30 km
  key(ix: number, iz: number) { return (ix + 32768) * 65536 + (iz + 32768); }
  add(x0: number, z0: number, x1: number, z1: number, item: T) {
    const c = this.cell;
    for (let ix = Math.floor(Math.min(x0, x1) / c); ix <= Math.floor(Math.max(x0, x1) / c); ix++)
      for (let iz = Math.floor(Math.min(z0, z1) / c); iz <= Math.floor(Math.max(z0, z1) / c); iz++) {
        const k = this.key(ix, iz);
        let l = this.cells.get(k);
        if (!l) this.cells.set(k, (l = []));
        l.push(item);
      }
  }
  at(ix: number, iz: number) { return this.cells.get(this.key(ix, iz)); }
}

/**
 * Busca un punto válido para aparecer: a pie, fuera de los edificios y dentro del mapa;
 * en coche, sobre la calzada más cercana y orientado según la calle y su sentido.
 */
export class SpawnFinder {
  private buildings = new Grid<number[]>(40);
  private walkEdges: Grid<Edge>;
  private driveEdges: Grid<Edge>;
  private readonly limit: number;

  constructor(city: City, private walk: Graph, private drive: Graph) {
    this.limit = city.meta.halfSize - 5;
    for (const b of city.buildings) {
      if (b.part) continue; // las partes están dentro de su edificio
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < b.r.length; i += 2) {
        x0 = Math.min(x0, b.r[i]); x1 = Math.max(x1, b.r[i]);
        z0 = Math.min(z0, b.r[i + 1]); z1 = Math.max(z1, b.r[i + 1]);
      }
      this.buildings.add(x0, z0, x1, z1, b.r);
    }
    this.walkEdges = this.indexEdges(walk);
    this.driveEdges = this.indexEdges(drive);
  }

  private indexEdges(g: Graph) {
    const grid = new Grid<Edge>(30);
    for (const list of g.out) for (const e of list) {
      const a = g.nodes[e.from], b = g.nodes[e.to];
      grid.add(a.x, a.z, b.x, b.z, e);
    }
    return grid;
  }

  inside(x: number, z: number) {
    if (Math.abs(x) > this.limit || Math.abs(z) > this.limit) return true;
    const c = this.buildings.cell;
    return (this.buildings.at(Math.floor(x / c), Math.floor(z / c)) ?? []).some((r) => pointInRing(x, z, r));
  }

  /** Punto de la red más cercano, buscando en anillos crecientes de la rejilla (hasta `maxR` m). */
  private nearest(g: Graph, grid: Grid<Edge>, x: number, z: number, maxR: number) {
    const c = grid.cell, cx = Math.floor(x / c), cz = Math.floor(z / c);
    type Hit = { x: number; z: number; e: Edge; d: number };
    let best = null as Hit | null;
    for (let ring = 0; ring * c <= maxR + c; ring++) {
      for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        for (const e of grid.at(cx + i, cz + j) ?? []) {
          const a = g.nodes[e.from], b = g.nodes[e.to];
          const dx = b.x - a.x, dz = b.z - a.z;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
          const px = a.x + dx * t, pz = a.z + dz * t;
          const d = (px - x) ** 2 + (pz - z) ** 2;
          if (!best || d < best.d) best = { x: px, z: pz, e, d };
        }
      }
      // un punto a distancia d puede estar como mucho en el anillo ceil(d / celda): si ya lo cubrimos, paramos
      if (best && Math.sqrt(best.d) <= ring * c) break;
    }
    return best && best.d <= maxR * maxR ? best : null;
  }

  /** Dónde aparece el personaje: el punto pinchado si es calle o plaza; si es un edificio, la calle más cercana. */
  forWalk(x: number, z: number, maxR = 250): SpawnPoint | null {
    if (!this.inside(x, z)) return { x, z, yaw: 0 };
    const p = this.nearest(this.walk, this.walkEdges, x, z, maxR);
    return p ? { x: p.x, z: p.z, yaw: 0 } : null;
  }

  /** Dónde aparece el coche: en el carril derecho de la calzada más cercana, mirando en su sentido. */
  forDrive(x: number, z: number, maxR = 250): SpawnPoint | null {
    const p = this.nearest(this.drive, this.driveEdges, x, z, maxR);
    if (!p) return null;
    const a = this.drive.nodes[p.e.from], b = this.drive.nodes[p.e.to];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
    const lane = p.e.oneway ? 0 : Math.min(p.e.w / 4, 1.9); // mismo carril que el tráfico (agents.ts)
    return { x: p.x - dz * lane, z: p.z + dx * lane, yaw: Math.atan2(dx, dz) };
  }
}
