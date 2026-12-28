import type { PhotoWalls } from './photos';
import { groundY } from '../terrain';
import type { Wall } from '../physics';
import type { Barrier } from '../types';
import { quad, shade, type Builder } from './builder';
import { arcadeWall, box, Frame } from './frame';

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
  if (w.arch && w.h && w.p.length === 4) {
    const [ax, az, bx, bz] = w.p;
    const f = Frame.ofEdge(w.p, 0, groundY((ax + bx) / 2, (az + bz) / 2));
    const { width, spring } = w.arch;
    const pier = f.len - width;
    if (pier > 0 && width > 0 && spring > 0 && spring + width / 2 < w.h) {
      arcadeWall(b, f, 0, f.len, -0.65, w.h, 1, { pier, spring, d0: -HALF, d1: HALF, color, seg: 24 });
      box(b, f, 0, f.len, w.h, w.h + 0.14, -0.36, 0.36, '#976141', true);
      if (w.arch.fanlight) {
        const c = f.len / 2, r = width / 2, iron = '#25221f';
        box(b, f, c - r, c + r, spring - 0.04, spring + 0.04, -0.035, 0.035, iron, true);
        for (const sign of [-1, 1]) {
          const n = [sign * f.nx, 0, sign * f.nz];
          const pt = (a: number, radius: number, off = 0) => f.pt(c + Math.cos(a) * radius - Math.sin(a) * off,
            spring + Math.sin(a) * radius + Math.cos(a) * off, sign * 0.02);
          const uv = [0, 0, 0.1, 0, 0, 0.1, 0.1, 0.1];
          for (let i = 0; i < 32; i++) {
            const a = i * Math.PI / 32, z = (i + 1) * Math.PI / 32;
            for (const radius of [r * 0.29, r * 0.9]) {
              quad(b, pt(a, radius), pt(z, radius), pt(a, radius + 0.035), pt(z, radius + 0.035), n, iron, uv);
            }
            if (i % 2 === 1) quad(b, pt(a, r * 0.29, -0.015), pt(a, r, -0.015), pt(a, r * 0.29, 0.015), pt(a, r, 0.015), n, iron, uv);
          }
        }
      }
      const opening = { uc: f.len / 2, w: width, spring, rise: width / 2 };
      for (const face of [f, Frame.ofEdge(w.p, 1, f.y0)]) {
        photos?.arched(face.out(HALF + 0.025), 0, w.h, opening, 24);
      }
      for (const [a, e] of [[0, pier / 2], [f.len - pier / 2, f.len]]) {
        const [x, , z] = f.pt(a, 0, 0), [u, , v] = f.pt(e, 0, 0);
        walls.push({ ax: x, az: z, bx: u, bz: v, y0: f.y0 - 0.65, y1: f.y0 + w.h });
      }
      return;
    }
  }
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
      if (photos) {
        const [x0, , z0] = f.pt(u0, 0, 0), [x1, , z1] = f.pt(u1, 0, 0);
        const offset = half + 0.025;
        photos.draw(x0, z0, x1, z1, f.y0, top, offset, w.k === 'w');
        photos.draw(x1, z1, x0, z0, f.y0, top, offset, w.k === 'w');
      }
      for (const d of [-half, half]) {
        walls.push({ ax: ax + dx * a - dz * d, az: az + dz * a + dx * d, bx: ax + dx * e - dz * d, bz: az + dz * e + dx * d, y0: low - 0.5, y1: top + 0.12 });
      }
    }
  }
}
