import type { Wall } from '../physics';
import { CarriagewayIndex } from '../roads';
import { groundY } from '../terrain';
import type { Road } from '../types';
import { shade, type Builder } from './builder';
import { box, Frame } from './frame';

const TREAD = 0.36, RISER = 0.17; // m: huella y tabica de una escalera de calle
const SIDE = 0.9; // m que se cierran a los coches a cada lado: lo que sobra entre la escalera y sus muros

/** Escaleras a ras de calle: peldaños que siguen la cuesta y, si no tienen rampa, cierre para los coches (a pie se sube igual). */
export function stairs(b: Builder, roads: readonly Road[], y: number, color: string, walls: Wall[]) {
  // el cierre no puede invadir una calzada ni una calle peatonal, por donde sí se circula
  const street = new CarriagewayIndex(roads.filter((r) => r.k !== 'steps' && !r.b).map((r) => (r.k === 'pedestrian' ? { ...r, k: 'service' } : r)), 0.2);
  for (const r of roads) {
    if (r.k !== 'steps' || r.b || r.tu) continue;
    const across: [number, number, number, number][] = [];
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, az, bx, bz] = r.p.slice(i, i + 4), len = Math.hypot(bx - ax, bz - az);
      if (len < TREAD) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len, n = stepCount(len, Math.abs(groundY(bx, bz) - groundY(ax, az)));
      for (let k = 0; k < n; k++) {
        const u0 = (len * k) / n, u1 = (len * (k + 1)) / n, at = (u: number) => groundY(ax + dx * u, az + dz * u);
        const top = Math.max(at(u0), at(u1)), low = Math.min(at(u0), at(u1));
        if (top - low < 0.03) continue; // rellano
        box(b, new Frame(ax, az, dx, dz, low + y, len), u0, u1, -0.1, top - low + 0.02, -r.w / 2, r.w / 2, shade(color, k % 2 ? 0.96 : 1), true);
      }
      for (let u = 0.4; u < len; u += 0.5) across.push([ax + dx * u, az + dz * u, -dz, dx]);
    }
    if (r.rp) continue;
    const half = r.w / 2 + SIDE;
    const free = across.filter(([x, z, nx, nz]) => [-1, 0, 1].every((s) => !street.hits(x + nx * half * s, z + nz * half * s)));
    // uno abajo y otro arriba
    for (const [x, z, nx, nz] of free.length > 1 ? [free[0], free[free.length - 1]] : free) {
      const g = groundY(x, z);
      walls.push({ ax: x - nx * half, az: z - nz * half, bx: x + nx * half, bz: z + nz * half, y0: g - 1, y1: g + 1.5, car: true });
    }
  }
}

const stepCount = (len: number, rise: number) => Math.max(1, Math.round(Math.min(len / 0.28, Math.max(rise / RISER, len / TREAD / 2))));
