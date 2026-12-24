import type { City } from './types';
import { pointInRing, segDist2, type Segment } from './geometry';
import { SpatialGrid } from './spatialGrid';

type NamedSegment = Segment & { name: string };

/** Calle y barrio en los que se está, para el indicador de la esquina. */
export class StreetIndex {
  private grid = new SpatialGrid<NamedSegment>(50);

  constructor(private city: City) {
    for (const r of city.roads) {
      if (!r.n || r.tu) continue;
      for (let i = 0; i < r.p.length - 2; i += 2) {
        const s = { name: r.n, ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3] };
        this.grid.addSegment(s, s);
      }
    }
  }

  /** Nombre de la calle más cercana al punto (x, z), o null si no hay ninguna a menos de maxDist. */
  nearestStreet(x: number, z: number, maxDist = 35): string | null {
    for (const p of this.city.plazas) if (p.n && pointInRing(x, z, p.r)) return p.n;
    let best: string | null = null;
    let bestD2 = maxDist * maxDist;
    const cx = this.grid.index(x), cz = this.grid.index(z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const s of this.grid.at(cx + i, cz + j) ?? []) {
        const d2 = segDist2(x, z, s.ax, s.az, s.bx, s.bz);
        if (d2 < bestD2) { bestD2 = d2; best = s.name; }
      }
    }
    return best;
  }

  /** Barrio más cercano según los nodos place=* de OSM. */
  nearestZone(x: number, z: number): string {
    let best = 'Salamanca';
    let bestD = Infinity;
    for (const p of this.city.places) {
      const d = Math.hypot(p.p[0] - x, p.p[1] - z);
      if (d < bestD) { bestD = d; best = p.n; }
    }
    return best;
  }
}
