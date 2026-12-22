import { pointInRing } from './geometry';
import type { Edge, Graph } from './network';
import { SpatialGrid } from './spatialGrid';
import type { City } from './types';

export interface SpawnPoint {
  x: number;
  z: number;
  /** Dirección de la calle (solo para coches). */
  yaw: number;
}

/**
 * Busca un punto válido para aparecer: a pie, fuera de los edificios y dentro del mapa;
 * en coche, sobre la calzada más cercana y orientado según la calle y su sentido.
 */
export class SpawnFinder {
  private buildings = new SpatialGrid<number[]>(40);
  private walkEdges: SpatialGrid<Edge>;
  private driveEdges: SpatialGrid<Edge>;
  private readonly limit: number;

  constructor(city: City, private walk: Graph, private drive: Graph) {
    this.limit = city.meta.halfSize - 5;
    for (const b of city.buildings) {
      if (b.part) continue; // las partes están dentro de su edificio
      this.buildings.addRing(b.r, b.r);
    }
    this.walkEdges = this.indexEdges(walk);
    this.driveEdges = this.indexEdges(drive);
  }

  private indexEdges(g: Graph) {
    const grid = new SpatialGrid<Edge>(30);
    for (const list of g.out) for (const e of list) {
      const a = g.nodes[e.from], b = g.nodes[e.to];
      grid.add(a.x, a.z, b.x, b.z, e);
    }
    return grid;
  }

  inside(x: number, z: number) {
    if (Math.abs(x) > this.limit || Math.abs(z) > this.limit) return true;
    return this.buildings.near(x, z)?.some((r) => pointInRing(x, z, r)) ?? false;
  }

  /** Punto de la red más cercano, buscando en anillos crecientes de la rejilla (hasta `maxR` m). */
  private nearest(g: Graph, grid: SpatialGrid<Edge>, x: number, z: number, maxR: number) {
    const c = grid.cell, cx = grid.index(x), cz = grid.index(z);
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
