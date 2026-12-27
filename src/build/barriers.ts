import type { PhotoWalls } from './photos';
import { groundY } from '../terrain';
import type { Wall } from '../physics';
import type { Barrier } from '../types';
import { shade, type Builder } from './builder';
import { box, Frame } from './frame';

const HALF = 0.25, THICK = 0.5; // m de semiespesor: tapia, y muro que sostiene tierra (tapa el escalón del relieve, que va cada 0,5 m)
const BAY = 5; // m: la coronación sigue la cuesta a tramos de esta longitud
const PARAPET = 1; // m de pretil sobre el lado alto de un muro de contención
const FENCE = 1.9; // m de una tapia sin altura en OSM
const MITER = 1; // tope del solape en un quiebro cerrado, en semiespesores
const HOLDS = 1.5; // m de desnivel a partir de los que una tapia sostiene tierra y basta con el pretil

/** Tangente del medio giro en el vértice `i` del muro, positiva si gira hacia la normal (-dz, dx). 0 en los extremos. */
function halfTurn(p: readonly number[], i: number) {
  if (i < 2 || i + 3 >= p.length) return 0;
  const ax = p[i] - p[i - 2], az = p[i + 1] - p[i - 1], bx = p[i + 2] - p[i], bz = p[i + 3] - p[i + 1];
  const t = Math.tan(Math.atan2(ax * bz - az * bx, ax * bx + az * bz) / 2);
  return Math.max(-MITER, Math.min(MITER, t));
}

/**
 * Muro de contención o tapia: arranca bajo el lado más bajo y acaba en pretil sobre el más alto, así que desde la calle de abajo
 * se ve entero y desde la de arriba solo el pretil. Añade su colisión, que llega hasta la coronación.
 */
export function barrierWall(b: Builder, w: Barrier, color: string, walls: Wall[], photos?: PhotoWalls) {
  const last = w.p.length - 4;
  for (let i = 0; i <= last; i += 2) {
    const [ax, az, bx, bz] = w.p.slice(i, i + 4), len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len, bays = Math.max(1, Math.round(len / BAY));
    const turn0 = halfTurn(w.p, i), turn1 = halfTurn(w.p, i + 2);
    for (let k = 0; k < bays; k++) {
      const u0 = (len * k) / bays, u1 = (len * (k + 1)) / bays, ground: number[] = [];
      for (const u of [u0, (u0 + u1) / 2, u1]) for (const d of [-1.5, -0.9, 0.9, 1.5]) ground.push(groundY(ax + dx * u - dz * d, az + dz * u + dx * d));
      const low = Math.min(...ground), high = Math.max(...ground);
      const top = Math.max(high + (w.k === 'w' && high - low < HOLDS ? w.h ?? FENCE : PARAPET), low + (w.h ?? 0));
      const half = high - low < HOLDS ? HALF : THICK;
      const f = new Frame(ax, az, dx, dz, low - 0.5, len);
      // los tramos se solapan en las esquinas lo justo para que no quede rendija ni asome uno por la cara del otro
      const t0 = k === 0 ? turn0 : 0, t1 = k === bays - 1 ? turn1 : 0;
      const a = u0 - half * Math.abs(t0), e = u1 + half * Math.abs(t1), h = top - low + 0.5;
      box(b, f, a, e, 0, h, -half, half, color, true);
      box(b, f, a, e, h, h + 0.12, -half - 0.06, half + 0.06, shade(color, 1.08), true);
      if (photos && w.k === 'r') {
        const [x0, , z0] = f.pt(u0, 0, 0), [x1, , z1] = f.pt(u1, 0, 0);
        const offset = half + 0.025;
        // cada cara acaba en la bisectriz del quiebro: se alarga por fuera y se acorta por dentro
        photos.draw(x0, z0, x1, z1, f.y0, top, offset, [-t0 * offset, t1 * offset]);
        photos.draw(x1, z1, x0, z0, f.y0, top, offset, [t1 * offset, -t0 * offset]);
      }
      for (const d of [-half, half]) {
        walls.push({ ax: ax + dx * a - dz * d, az: az + dz * a + dx * d, bx: ax + dx * e - dz * d, bz: az + dz * e + dx * d, y0: low - 0.5, y1: top + 0.12 });
      }
    }
  }
}
