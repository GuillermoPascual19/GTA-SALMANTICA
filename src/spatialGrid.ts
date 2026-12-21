import { ringBounds, type Segment } from './geometry';
import type { Flat } from './types';

/**
 * Rejilla uniforme para buscar qué hay cerca de un punto sin recorrer toda la ciudad. Cada elemento se apunta
 * en todas las celdas que toca su caja. La clave es numérica (sin strings ni memoria nueva por consulta, porque
 * se consulta varias veces por fotograma); vale para coordenadas de celda en ±32768.
 */
export class SpatialGrid<T> {
  private readonly cells = new Map<number, T[]>();
  constructor(readonly cell: number) {}

  private key(ix: number, iz: number) { return (ix + 32768) * 65536 + (iz + 32768); }

  /** Índice de la celda a la que pertenece una coordenada. */
  index(v: number) { return Math.floor(v / this.cell); }

  /** Apunta `item` en las celdas que toca la caja con esquinas (x0, z0) y (x1, z1), en cualquier orden. */
  add(x0: number, z0: number, x1: number, z1: number, item: T) {
    const i0 = this.index(Math.min(x0, x1)), i1 = this.index(Math.max(x0, x1));
    const j0 = this.index(Math.min(z0, z1)), j1 = this.index(Math.max(z0, z1));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this.key(i, j);
      const list = this.cells.get(k);
      if (list) list.push(item);
      else this.cells.set(k, [item]);
    }
  }

  /** Apunta un segmento con `margin` metros alrededor. */
  addSegment(s: Segment, item: T, margin = 0) {
    this.add(
      Math.min(s.ax, s.bx) - margin, Math.min(s.az, s.bz) - margin,
      Math.max(s.ax, s.bx) + margin, Math.max(s.az, s.bz) + margin, item,
    );
  }

  /** Apunta un anillo por su caja. */
  addRing(r: Flat, item: T) {
    const b = ringBounds(r);
    this.add(b.x0, b.z0, b.x1, b.z1, item);
  }

  /** Elementos de la celda (ix, iz), o undefined si está vacía. */
  at(ix: number, iz: number): readonly T[] | undefined { return this.cells.get(this.key(ix, iz)); }

  /** Elementos de la celda en la que cae el punto (x, z). */
  near(x: number, z: number) { return this.at(this.index(x), this.index(z)); }
}
