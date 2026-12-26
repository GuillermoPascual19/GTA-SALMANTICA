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
const HOLDS = 1.5; // m de desnivel a partir de los que una tapia sostiene tierra y basta con el pretil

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
    for (let k = 0; k < bays; k++) {
      const u0 = (len * k) / bays, u1 = (len * (k + 1)) / bays, ground: number[] = [];
      for (const u of [u0, (u0 + u1) / 2, u1]) for (const d of [-1.5, -0.9, 0.9, 1.5]) ground.push(groundY(ax + dx * u - dz * d, az + dz * u + dx * d));
      const low = Math.min(...ground), high = Math.max(...ground);
      const top = Math.max(high + (w.k === 'w' && high - low < HOLDS ? w.h ?? FENCE : PARAPET), low + (w.h ?? 0));
      const half = high - low < HOLDS ? HALF : THICK;
      const f = new Frame(ax, az, dx, dz, low - 0.5, len);
      // los tramos se solapan en las esquinas para que no quede rendija
      const a = k === 0 && i > 0 ? u0 - half : u0, e = k === bays - 1 && i < last ? u1 + half : u1, h = top - low + 0.5;
      box(b, f, a, e, 0, h, -half, half, color, true);
      box(b, f, a, e, h, h + 0.12, -half - 0.06, half + 0.06, shade(color, 1.08), true);
      if (photos && w.k === 'r') {
        const [x0, , z0] = f.pt(u0, 0, 0), [x1, , z1] = f.pt(u1, 0, 0);
        const offset = half + 0.025;
        photos.draw(x0, z0, x1, z1, f.y0, top, offset);
        photos.draw(x1, z1, x0, z0, f.y0, top, offset);
      }
      for (const d of [-half, half]) {
        walls.push({ ax: ax + dx * a - dz * d, az: az + dz * a + dx * d, bx: ax + dx * e - dz * d, bz: az + dz * e + dx * d, y0: low - 0.5, y1: top + 0.12 });
      }
    }
  }
}
