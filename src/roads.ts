import { segDist2, type Segment } from './geometry';
import { SpatialGrid } from './spatialGrid';
import type { Road } from './types';

/** Tipos de vía de OSM por los que circulan coches. */
export const CAR_ROADS = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'service', 'living_street',
]);

/** Vías bajo las que se alisa el relieve: calzadas y calles peatonales (no sendas, escaleras ni puentes). */
export function smoothRoads(roads: readonly Road[]): Road[] {
  return roads.filter((r) => !r.b && !r.tu && (CAR_ROADS.has(r.k) || r.k === 'pedestrian'));
}

/**
 * Índice espacial de las calzadas para saber si un punto cae sobre una (farolas y árboles no pueden
 * quedar en mitad de la calle). `margin` se suma al semiancho de cada calzada.
 */
export class CarriagewayIndex {
  private grid = new SpatialGrid<Segment & { half: number; r: Road }>(24);

  constructor(roads: readonly Road[], margin: number) {
    for (const r of roads) {
      if (!CAR_ROADS.has(r.k) || r.tu) continue;
      const half = r.w / 2 + margin;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const s = { ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], half, r };
        this.grid.addSegment(s, s, half);
      }
    }
  }

  /** true si por (x, z) pasa una calzada transversal a la dirección (dx, dz): es el interior de un cruce. */
  crossed(x: number, z: number, dx: number, dz: number, except?: Road): boolean {
    return (this.grid.near(x, z) ?? []).some((s) => {
      if (s.r === except) return false;
      const l = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
      return Math.abs(((s.bx - s.ax) * dx + (s.bz - s.az) * dz) / l) < 0.75 && segDist2(x, z, s.ax, s.az, s.bx, s.bz) < s.half * s.half;
    });
  }

  /**
   * true si (x, z) está sobre alguna calzada (con su margen). Con `except` no cuentan esa vía ni las que
   * llevan su mismo nombre (OSM trocea una calle en varias vías que se solapan en las uniones).
   */
  hits(x: number, z: number, except?: Road): boolean {
    const l = this.grid.near(x, z);
    if (!l) return false;
    for (const s of l) {
      if (except && (s.r === except || (except.n !== null && s.r.n === except.n))) continue;
      if (segDist2(x, z, s.ax, s.az, s.bx, s.bz) < s.half * s.half) return true;
    }
    return false;
  }
}
