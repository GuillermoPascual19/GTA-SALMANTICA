import { hash, quad, shade } from './builder';
import { arcadeWall, box, disc, domeProfile, fill, Frame, gable, lathe, panel, surround } from './frame';
import {
  balustrade,
  ballAt, bell, belfryWall, clock, coatOfArms, column, cresting, cross, crownedShield, frieze, gallery, INK, motifs, pinnacleAt, plateresque, portal, portico, shell, windowAt,
} from './kit';
import { type ArchHole, ellipse } from './photos';
import type { Paints, Site, Solid } from './site';
import { dressWall } from './styles';

/**
 * Recetas de los edificios que cualquiera reconocería. Una receta dice qué fachada se viste (`toward`: el punto hacia
 * el que mira; `street`: la calle a la que da) y con qué piezas del kit. Lo que no está aquí se viste por estilo.
 */
export interface Landmark {
  of: RegExp;
  toward?: [number, number];
  street?: RegExp;
  /** Extremos del paño [ax, az, bx, bz] cuando el Catastro parte la fachada real en trozos (la calle a su izquierda). */
  span?: [number, number, number, number];
  /** Tramos de muro a la calle [ax, az, bx, bz] ante recintos que el Catastro deja sin altura. */
  screens?: [number, number, number, number][];
  /** Dónde va la placa con el nombre: desvío desde el centro y altura. Por defecto, a un lado de la puerta; null, sin placa. */
  plaque?: [number, number] | null;
  /** Los muros (todos, o los cuerpos que se digan) no llevan el vestido de su estilo: los pone `extra`. */
  bare?: boolean | ((s: Solid) => boolean);
  /** `photo` dibuja la foto de ese plano (con un arco recortado, si se pide), y dice si la hay: entonces la receta solo pone el volumen. */
  facade?: (p: Paints, f: Frame, h: number, color: string, photo: (f: Frame, v0: number, v1: number, hole?: ArchHole) => boolean) => void;
  /** Remates que no van en una fachada: torres, cúpulas. `covered`: ese tramo de muro ya lleva foto. */
  extra?: (p: Paints, solids: readonly Solid[], site: Site, color: string, covered: (f: Frame, v0: number, v1: number) => boolean) => void;
}

/** Torre exenta o adosada: caña, cuerpo de campanas y remate. */
function tower(p: Paints, x: number, z: number, y: number, side: number, h: number, color: string, o: { spire?: number; dome?: number; sides?: number; dx?: number; dz?: number } = {}) {
  const { spire = 0, dome = 0, dx = 1, dz = 0 } = o;
  const lt = shade(color, 1.06), r = side / 2;
  // cuatro caras: cada una en su marco, con sus vanos
  for (const [ux, uz] of [[dx, dz], [-dz, dx], [-dx, -dz], [dz, -dx]]) {
    const nx = uz, nz = -ux;
    const f = new Frame(x - ux * r + nx * r, z - uz * r + nz * r, ux, uz, y, side);
    panel(p.stone, f, 0, side, -2, h, 0, color);
    for (const t of [0.34, 0.66]) box(p.stone, f, -0.15, side + 0.15, h * t - 0.15, h * t + 0.15, 0, 0.2, lt);
    windowAt(p, f, r, h * 0.45, side * 0.16, h * 0.1, lt, { kind: 'round', glass: INK.dark });
    for (const s of side > 5 ? [0.3, 0.7] : [0.5]) windowAt(p, f, side * s, h * 0.72, side * 0.22, h * 0.18, lt, { kind: 'round', glass: INK.dark });
    box(p.stone, f, -0.35, side + 0.35, h - 0.4, h, 0, 0.35, lt);
  }
  const top = y + h;
  for (const a of [-1, 1]) for (const b of [-1, 1]) pinnacleAt(p.stone, x + (dx * a - dz * b) * (r - 0.3), top, z + (dz * a + dx * b) * (r - 0.3), side * 0.42, lt);
  const rot = Math.atan2(dz, dx) + Math.PI / 8;
  lathe(p.roof, x, top, z, [[r * 1.41, 0], [0, 0.02]], 4, color, rot + Math.PI / 8);
  if (spire) lathe(p.stone, x, top, z, [[r * 0.8, 0], [r * 0.8, side * 0.12], [0, spire]], 8, lt, rot);
  if (dome) domeAt(p, x, top, z, r * 0.8, dome, color);
  cross(p.plain, x, top + Math.max(spire, dome ? dome + r * 1.1 : 0), z, 1.6, new Frame(x, z, dx, dz, y, 1));
}

/** Tambor, media naranja y linterna. */
function domeAt(p: Paints, x: number, y: number, z: number, r: number, h: number, color: string, slate = false) {
  const lt = shade(color, 1.06), drum = h * 0.3;
  lathe(p.stone, x, y, z, [[r * 1.05, 0], [r * 1.05, drum], [r * 1.14, drum], [r * 1.14, drum + 0.3], [r, drum + 0.3]], 16, lt);
  lathe(slate ? p.roof : p.stone, x, y + drum + 0.3, z, domeProfile(r, h - drum, 7), 16, slate ? '#8d9299' : color);
  const t = y + h + 0.2, l = r * 0.2;
  lathe(p.stone, x, t - 0.2, z, [[l, 0], [l, r * 0.45], [l * 1.35, r * 0.48], [l * 1.1, r * 0.55], [0, r * 0.85]], 8, lt);
  ballAt(p.stone, x, t + r * 0.6, z, l * 0.5, lt);
}

/** Cúpula de piedra o plomo con nervios: `n` gajos, algo mayor que la que ya trae el mapa para taparla. */
function ribbedDome(p: Paints, x: number, y: number, z: number, r: number, h: number, n: number, color: string, rib: string, w: number) {
  const prof = domeProfile(r, h, 8), seg = Math.max(16, n);
  lathe(p.stone, x, y, z, prof, seg, color);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    for (let k = 0; k < 7; k++) {
      const [r0, h0] = prof[k], [r1, h1] = prof[k + 1], l = Math.hypot(r1 - r0, h1 - h0), nr = (h1 - h0) / l, ny = (r0 - r1) / l;
      const at = (q: number, v: number, t: number, o: number) => [x + c * (q + nr * o) - s * t, y + v + ny * o, z + s * (q + nr * o) + c * t];
      const w0 = w * Math.max(0.4, r0 / r) / 2, w1 = w * Math.max(0.4, r1 / r) / 2;
      quad(p.trim, at(r0, h0, -w0, w), at(r0, h0, w0, w), at(r1, h1, -w1, w), at(r1, h1, w1, w), [c * nr, ny, s * nr], rib, [0, 0, 0.1, 0, 0, 0.6, 0.1, 0.6]);
      for (const t of [-1, 1]) quad(p.trim, at(r0, h0, t * w0, 0), at(r0, h0, t * w0, w), at(r1, h1, t * w1, 0), at(r1, h1, t * w1, w), [-s * t, 0, c * t], shade(rib, 0.8), [0, 0, 0.1, 0, 0, 0.6, 0.1, 0.6]);
    }
  }
}

/** Linterna de n huecos entre dos cornisas. */
function lanternAt(p: Paints, x: number, y: number, z: number, r: number, h: number, n: number, color: string) {
  const w = r * 2 * Math.sin(Math.PI / n);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), q = new Frame(x + c * r + (s * w) / 2, z + s * r - (c * w) / 2, -s, c, y, w);
    fill(p.plain, q, { uc: w / 2, w: w * 0.5, v0: h * 0.2, vs: h * 0.66, kind: 'round' }, 0.08, INK.dark, 6);
    column(p.trim, q, 0, 0.1, h * 0.1, h * 0.88, w * 0.12, color, 6);
  }
  for (const v of [0, h * 0.88]) lathe(p.trim, x, y + v, z, [[r, 0], [r + 0.4, h * 0.03], [r + 0.4, h * 0.09], [r, h * 0.12]], 16, color);
}

/** Aguja gótica: pináculos menores alrededor de la base y frondas por las aristas. */
function crocketed(p: Paints, x: number, y: number, z: number, r: number, h: number, color: string) {
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.33; pinnacleAt(p.trim, x + Math.cos(a) * r, y - h * 0.35, z + Math.sin(a) * r, h * 0.7, color, 0.22); }
  for (let k = 1; k < 6; k++) {
    const q = r * (1 - k / 6.6);
    lathe(p.trim, x, y + (h * k) / 6.6, z, [[q, -0.12], [q + 0.24, 0.1], [q, 0.2]], 8, color);
  }
}

/** Marco reducido y centrado sobre una fachada, para recetas que ocupan solo una parte. */
const mid = (f: Frame) => f.len / 2;

export const LANDMARKS: Landmark[] = [
  {
    // más de trescientas vieiras al tresbolillo sobre las dos fachadas a la calle
    of: /^casa de las conchas$/i,
    bare: true,
    extra: (p, solids, site, color, covered) => {
      const lt = shade(color, 1.14);
      for (const s of solids) for (const a of site.faces(s)) {
        const { f } = a;
        if (f.len < 2.6 || s.y0 > s.g0 + 2 || covered(f, a.from, a.h)) continue;
        const [x, , z] = f.pt(f.len / 2, 0, 1);
        const st = site.street(x, z);
        // el ala de la Rúa es lisa, con ventanas recercadas: las conchas solo están en el cuerpo de la esquina
        if (a.hole || a.from > 3 || !st || st.d > 13 || s.eave - s.g0 < 15) { dressWall(p, a, 'palace', color, 7); continue; }
        // ventanas góticas geminadas arriba y rejas pequeñas abajo, muy separadas; el resto, conchas
        const n = Math.max(1, Math.round(f.len / 7)), taken: [number, number, number, number][] = [];
        for (let i = 0; i < n; i++) {
          const u = (f.len * (i + 0.5)) / n;
          windowAt(p, f, u, a.h * 0.55, 1.7, 2.6, lt, { kind: 'round', lights: 2, head: 'none', frame: 0.25 });
          taken.push([u - 1.35, u + 1.35, a.h * 0.55 - 0.6, a.h * 0.55 + 3.3]);
          if (Math.abs(u - f.len / 2) < 2.4) { taken.push([f.len / 2 - 1.9, f.len / 2 + 1.9, 0, 6.8]); continue; }
          windowAt(p, f, u, 2.4, 1.2, 1.5, lt, { grille: true, frame: 0.2 });
          taken.push([u - 1.1, u + 1.1, 1.9, 4.4]);
        }
        box(p.stone, f, 0, f.len, 0, 0.9, 0, 0.12, shade(color, 0.85));
        const cols = Math.floor(f.len / 1.3), rows = Math.floor((a.h - 2.2) / 1.25);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols - (r % 2); c++) {
          const u = 0.65 + (c + (r % 2) / 2) * (f.len / cols), v = 2 + r * 1.25;
          if (u > f.len - 0.4 || taken.some(([u0, u1, v0, v1]) => u > u0 - 0.35 && u < u1 + 0.35 && v > v0 - 0.4 && v < v1 + 0.4)) continue;
          shell(p.trim, f, u, v, 0.44, lt);
        }
      }
    },
    toward: [-172, 238],
    facade: (p, f, h, c, photo) => {
      if (photo(f.out(0.02), 0, h)) { // el dintel tallado y el escudo vienen en la foto
        portal(p, f, mid(f), c, { w: 2.6, h: 3.6, kind: 'flat' });
        return;
      }
      portal(p, f, mid(f), c, { w: 2.3, h: 3.8, kind: 'flat' });
      coatOfArms(p.stone, f, mid(f), 5.4, 0.9, shade(c, 1.1));
    },
  },
  {
    // fachada rica del Patio de Escuelas: el tapiz plateresco de la rana
    of: /escuelas mayores/i,
    plaque: null,
    span: [-278.2, 402.5, -272.4, 391],
    screens: [[-279.6, 413, -278.1, 402.7], [-272.3, 390.8, -263.7, 381]],
    facade: (p, f, _h, c0, photo) => {
      // piedra más dorada que la de alrededor; el telón es más alto que el zaguán que tiene detrás
      const c = shade('#e6b170', 1), lt = shade(c, 1.07), u = mid(f), H = 19.4, w = 9.8;
      box(p.stone, f, 0, f.len, 0, H, -5, 0, c0);
      const crown = () => {
        box(p.stone, f, 0, f.len, H - 0.1, H + 0.35, -0.6, 0.8, lt, true);
        box(p.carved, f, u - w / 2, u + w / 2, H + 0.35, H + 1.2, 0.1, 0.4, c, true);
        cresting(p.trim, f.sub(u - w / 2, w).out(0.4), H + 1.2, lt, 1.4, 1.5);
      };
      if (photo(f.out(0.06), 0, H)) {
        crown();
        return;
      }
      // dos puertas gemelas de arco carpanel bajo una moldura común
      for (const s of [-1, 1]) portal(p, f, u + s * 1.95, c, { w: 3, h: 5.2, kind: 'segment', orders: 2, door: '#96614c' });
      box(p.trim, f, u - 0.22, u + 0.22, 0, 4.6, 0, 0.4, lt);
      // medallón de los Reyes Católicos; escudos coronados; el papa entre medallones
      plateresque(p, f, u - w / 2, u + w / 2, 6.3, H - 0.4, c, [
        ['carving', 'carving', 'medallion', 'carving', 'carving'],
        ['niche', 'shield', 'shield', 'shield', 'niche'],
        ['medallion', 'medallion', 'niche', 'medallion', 'medallion'],
      ], [1.6, 2, 2.6, 2, 1.6]);
      // fustes laterales que nacen de una ménsula y acaban en pináculo
      for (const s of [-1, 1]) {
        const x = u + s * (w / 2 + 0.55), [px, py, pz] = f.pt(x, 4.2, 0.25);
        lathe(p.trim, px, py, pz, [[0.05, 0], [0.3, 0.5], [0.35, 0.8], [0.62, 1.3], [0.62, 1.5]], 8, lt);
        box(p.carved, f, x - 0.45, x + 0.45, 5.7, H, 0, 0.7, c);
        for (const v of [10.4, 14.7]) box(p.trim, f, x - 0.6, x + 0.6, v - 0.2, v + 0.2, 0, 0.9, lt);
        const [qx, qy, qz] = f.pt(x, H, 0.3);
        pinnacleAt(p.stone, qx, qy, qz, 3.4, lt);
      }
      crown();
    },
  },
  {
    // San Esteban: arco triunfal con el retablo de piedra del martirio y pórtico de arcos a su derecha
    of: /^convento de san esteban$/i,
    span: [76.4, 503.5, 74.6, 484.5],
    plaque: null,
    facade: (p, f, _h, c, photo) => {
      const u = mid(f), lt = shade(c, 1.06), H = 26;
      box(p.stone, f, 0, f.len, 0, H + 1, -5, 0, c);
      const rw = 13, top = 23; // el retablo de la foto, bajo un arco hondo entre machones y por delante de los contrafuertes del Catastro
      if (photo(f.sub(u - rw / 2, rw).out(0.6), 0, top)) {
        const D = 3, R = rw / 2;
        arcadeWall(p.stone, f, u - R - 0.3, u + R + 0.3, 0, H, 1, { pier: 0.6, spring: top - R, d0: 0, d1: D, color: c, back: false, seg: 24 });
        surround(p.carved, f, { uc: u, w: rw, v0: 0, vs: top - R, kind: 'round' }, 0.7, D, D + 0.15, lt, 24);
        for (const s of [-1, 1]) {
          const x = u + s * (R + 1.55);
          box(p.stone, f, x - 1.25, x + 1.25, 0, H + 1, 0, D + 1, c);
          box(p.carved, f, x - 0.8, x + 0.8, 2, H - 9, D + 1, D + 1.12, lt);
          for (const v of [1.6, H - 9, H]) box(p.trim, f, x - 1.4, x + 1.4, v, v + 0.4, 0, D + 1.25, lt, true);
          const [px, py, pz] = f.pt(x, H + 1, D / 2 + 0.5);
          pinnacleAt(p.stone, px, py, pz, 5, lt);
          coatOfArms(p.trim, f.out(D + 0.1), u + s * (R - 1.1), top - 0.6, 0.9, shade(c, 0.88));
        }
        box(p.trim, f, u - R - 0.3, u + R + 0.3, H, H + 0.5, -0.4, D + 0.4, lt, true);
        gable(p.stone, f, u - R - 0.3, u + R + 0.3, H + 0.5, 3, -1, D, c);
        belfryWall(p, f.out(D - 0.5), u, H + 2.4, 3.6, 3.6, 1, lt);
        return;
      }
      const w = 15, aw = w - 3.4;
      const spring = H - aw / 2 - 1.2;
      surround(p.stone, f, { uc: u, w: aw, v0: 0, vs: spring, kind: 'round' }, 1.5, 0, 2.4, c, 20);
      surround(p.stone, f, { uc: u, w: aw, v0: 0, vs: spring, kind: 'round' }, 0.35, 0, 2.6, lt, 20);
      plateresque(p, f, u - aw / 2, u + aw / 2, 6, spring + 0.4, c, motifs(5, 3));
      disc(p.stone, f, u, spring + aw * 0.2, aw * 0.2, 0.35, lt, 16);
      disc(p.plain, f, u, spring + aw * 0.2, aw * 0.13, 0.4, INK.glass, 14);
      portal(p, f, u, c, { w: 3, h: 5.4, kind: 'round', orders: 2 });
      for (const s of [-1, 1]) {
        box(p.stone, f, u + s * (w / 2 + 0.4) - 0.9, u + s * (w / 2 + 0.4) + 0.9, 0, H + 2, 0, 2.6, c);
        const [x, y, z] = f.pt(u + s * (w / 2 + 0.4), H + 2, 1.3);
        pinnacleAt(p.stone, x, y, z, 4.5, lt);
      }
      cresting(p.trim, f.sub(u - w / 2, w).out(2.4), H + 0.4, lt, 1.7, 1.6);
    },
    extra: (p, solids, site, color) => {
      const f = site.facadeToward(solids.filter((s) => s.bd.h < 18), 20, 535);
      if (f && f.f.len > 12) gallery(p, f.f, 0.5, f.f.len - 0.5, 0, Math.min(8, f.h - 0.5), shade(color, 1.05), 4.2);
    },
  },
  {
    of: /^la clerecía$/i,
    span: [-179, 234.8, -172.5, 266],
    plaque: null,
    facade: (p, f0, _h, c) => {
      // telón de dos cuerpos entre seis columnas gigantes (sitio y cotas de OSM; motivos, de las fotos de Paul Maeyaert)
      const f = f0.out(0.3), L = f.len, u = mid(f), lt = shade(c, 1.07);
      const B1 = 15.4, B2 = 28; // cornisas de los dos cuerpos
      box(p.stone, f0, 0, L, -2, B2, -0.5, 0.3, c);
      const shafts = [1.3, 9.4, 12.4, 19.4, 22.4, L - 0.9];
      for (const [v0, v1, r, ped] of [[0, B1, 0.72, 2.6], [B1, B2, 0.55, 2.2]]) {
        // canecillos del entablamento; el de abajo, con florones
        const top = v1 - 0.4, arch = top - 2.1;
        box(p.trim, f, 0, L, arch - 0.1, arch + 0.35, 0, 0.3, lt);
        const n = Math.round(L / 1.15);
        for (let i = 0; i < n; i++) box(p.trim, f, (L * (i + 0.5)) / n - 0.17, (L * (i + 0.5)) / n + 0.17, top - 1.05, top, 0, 0.8, lt);
        box(p.carved, f, 0, L, arch + 0.45, top - 0.1, 0, 0.14, c);
        box(p.stone, f, 0, L, top, top + 0.35, 0, 1.1, lt, true);
        box(p.trim, f, -0.1, L + 0.1, top + 0.35, top + 0.65, -0.4, 1.4, lt, true);
        for (const x of shafts) {
          box(p.stone, f, x - r - 0.3, x + r + 0.3, v0 ? v0 : -2, v0 + ped - 0.25, 0, r * 2 + 0.35, c);
          box(p.trim, f, x - r - 0.4, x + r + 0.4, v0 + ped - 0.25, v0 + ped, 0, r * 2 + 0.45, lt);
          column(p.stone, f, x, r + 0.05, v0 + ped, arch - 1, r, lt, 14);
          // capitel compuesto, y el entablamento que se quiebra sobre la columna
          box(p.carved, f, x - r * 1.35, x + r * 1.35, arch - 1.1, arch - 0.1, 0, r * 2 + 0.3, lt);
          box(p.stone, f, x - r - 0.15, x + r + 0.15, arch, top, 0, r * 2 + 0.1, c);
          box(p.trim, f, x - r - 0.45, x + r + 0.45, top, top + 0.65, 0, r * 2 + 0.6, lt, true);
        }
      }
      // cartela oval con su orla de hojas y corona encima
      const cartouche = (x: number, v: number, r: number) => {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2, q = r * (i % 2 ? 1.02 : 1.16);
          disc(p.carved, f, x + Math.cos(a) * q * 0.8, v + Math.sin(a) * q * 1.12, r * 0.26, 0.16 + (i % 2) * 0.06, lt, 7);
        }
        for (const [q, d, k, m] of [[0.98, 0.26, p.trim, lt], [0.8, 0.34, p.trim, shade(c, 0.88)]] as const) {
          disc(k, f, x, v + r * 0.28, r * q * 0.86, d, m, 16);
          disc(k, f, x, v - r * 0.3, r * q * 0.8, d + 0.01, m, 16);
        }
        coatOfArms(p.trim, f.out(0.3), x, v - r * 0.1, r * 0.5, lt);
        const [cx, cy, cz] = f.pt(x, v + r * 1.2, 0.2);
        lathe(p.trim, cx, cy, cz, [[r * 0.5, 0], [r * 0.5, r * 0.18], [r * 0.68, r * 0.45], [r * 0.28, r * 0.6], [0, r * 0.75]], 10, lt);
      };
      const statue = (q: Frame, x: number, v: number, h: number, d = 0) => {
        const [sx, sy, sz] = q.pt(x, v, d);
        lathe(p.trim, sx, sy, sz, [[h * 0.2, 0], [h * 0.2, h * 0.1], [h * 0.15, h * 0.12], [h * 0.12, h * 0.4], [h * 0.17, h * 0.68], [h * 0.06, h * 0.78], [h * 0.09, h * 0.88], [0, h]], 8, lt);
      };
      // gradas, puertas adinteladas y, en el centro, la hornacina de san Ignacio
      for (let i = 0; i < 4; i++) box(p.stone, f, 0.4 - i * 0.1, L - 0.4 + i * 0.1, -2, 0.6 - i * 0.17, 1.8, 2.3 + i * 0.35, shade(c, 0.96));
      portal(p, f, u, c, { w: 3, h: 6.2, kind: 'flat', orders: 2, door: '#5a3227' });
      box(p.trim, f, u - 2.6, u + 2.6, 7, 7.5, 0, 0.7, lt);
      plateresque(p, f, u - 1.5, u + 1.5, 7.8, 12.2, c, [['niche']]);
      for (const s of [-1, 1]) {
        const x = u + s * 10.35;
        portal(p, f, x, c, { w: 2.4, h: 5, kind: 'flat', door: '#5a3227' });
        box(p.trim, f, x - 2.2, x + 2.2, 5.5, 5.8, 0, 0.5, lt);
        gable(p.trim, f, x - 2.2, x + 2.2, 5.8, 1, 0, 0.45, lt);
        disc(p.trim, f, x, 7.5, 1, 0.3, lt, 18);
        disc(p.stone, f, x, 7.5, 0.76, 0.32, shade(c, 0.9), 18);
        for (const t of [-1, 1]) { const [a, b, d] = f.pt(x + t * 1.9, 5.9, 0.25); pinnacleAt(p.trim, a, b, d, 1.7, lt); }
        cartouche(x, 10.4, 1.35);
        cartouche(x, B1 + 6.4, 1.5);
      }
      windowAt(p, f, u, B1 + 3.2, 2, 3.6, lt, { frame: 0.45, glass: INK.dark });
      box(p.trim, f, u - 1.9, u + 1.9, B1 + 7.5, B1 + 7.8, 0, 0.5, lt);
      gable(p.trim, f, u - 1.9, u + 1.9, B1 + 7.8, 1, 0, 0.45, lt);
      balustrade(p.stone, f.sub(0.3, L - 0.6).out(1.1), B2 + 0.25, lt, { every: 3.9, finial: 'ball' });
      // peineta: columnas, el relieve de la Asunción y estatuas en lo alto; la espadaña ya viene en el mapa
      const t = f.sub(10.7, L - 21.4).out(-0.9), w = t.len, m = w / 2, H1 = 36.2;
      box(p.stone, t, 0, w, B2, H1, -0.4, 0.1, c);
      plateresque(p, t, m - 2.4, m + 2.4, B2 + 1.5, H1 - 1, c, [['medallion']]);
      for (const x of [0.6, 1.9, w - 1.9, w - 0.6]) {
        column(p.trim, t, x, 0.5, B2 + 1.6, H1 - 0.9, 0.34, lt, 10);
        statue(t, x, H1 + 0.3, x > 1 && x < w - 1 ? 3.2 : 2.5, 0.2);
      }
      box(p.trim, t, -0.2, w + 0.2, H1 - 0.8, H1 - 0.2, -0.4, 0.95, lt, true);
      box(p.trim, t, -0.3, w + 0.3, H1 - 0.2, H1 + 0.3, -0.4, 1.15, lt, true);
      statue(t, m, 41.6, 3, -0.6);
    },
    extra: (p, solids, site, color) => {
      const lt = shade(color, 1.07);
      for (const s of solids) {
        const x = s.outer.filter((_, i) => i % 2 === 0), z = s.outer.filter((_, i) => i % 2);
        const w = Math.max(...x) - Math.min(...x);
        if (s.bd.m < 20 || w < 4.5) continue;
        if (w < 6) {
          // linterna de la cúpula: ocho huecos entre dos cornisas
          const cx = (Math.min(...x) + Math.max(...x)) / 2, cz = (Math.min(...z) + Math.max(...z)) / 2, r = w / 2;
          for (let i = 0; i < 8; i++) {
            const a = ((i + 0.5) * Math.PI) / 4, ca = Math.cos(a), sa = Math.sin(a);
            const q = new Frame(cx + ca * r + sa * 0.5, cz + sa * r - ca * 0.5, -sa, ca, s.y0, 1);
            fill(p.plain, q, { uc: 0.5, w: 0.75, v0: 1.6, vs: 4.8, kind: 'round' }, 0.06, INK.dark, 6);
          }
          for (const v of [0.6, 6.6]) lathe(p.trim, cx, s.y0 + v, cz, [[r, 0], [r + 0.4, 0.15], [r + 0.4, 0.45], [r, 0.6]], 16, lt);
          continue;
        }
        // cuerpos de las torres y tambor: pilastras en las esquinas y cornisa volada con bolas
        for (const a of site.faces(s)) {
          const { f, h } = a, [mx, , mz] = f.pt(f.len / 2, 0, 0);
          if (a.hole || f.len < 1.8 || h - a.from < 6) continue;
          // los vanos que miran a la portada: el vestido general se salta lo que queda detrás de ella
          if (w < 12 && (mx + 179) * 0.978 - (mz - 234.8) * 0.21 > -4.85) windowAt(p, f, f.len / 2, h * 0.28, Math.min(1.7, f.len * 0.36), h * 0.5, lt, { kind: 'round', balcony: s.bd.m < 30 && f.len > 3, glass: INK.dark });
          for (const u of [0.28, f.len - 0.28]) box(p.trim, f, u - 0.28, u + 0.28, a.from, h - 0.5, 0, 0.24, lt);
          frieze(p, f, 0, f.len, h - 0.75, 0.5, color, 0.26);
          box(p.trim, f, -0.2, f.len + 0.2, h - 0.35, h + 0.1, -0.3, 0.65, lt, true);
          if (w < 12 && f.len > 3) balustrade(p.trim, f, h + 0.1, lt, { every: 4, finial: 'ball', d: 0.45, h: 0.9 });
        }
      }
    },
  },
  {
    of: /^catedral nueva$/i,
    span: [-227.5, 478.7, -214.2, 440.1], // fachada occidental, de la torre a la esquina, por el frente de los machones
    plaque: null,
    bare: (s) => { const [x, z] = boxCenter(s); return s.bd.h > 46 && Math.hypot(x + 161.7, z - 483.9) < 11; }, // el cimborrio lo viste `extra`
    facade: (p, f, h, c, photo) => {
      const lt = shade(c, 1.07), dk = shade(c, 0.72);
      // tres calles: las puertas al fondo y, delante, los arcos entre machones (centro, ancho del paño y hueco del arco)
      const bays: [number, number, ArchHole][] = [
        [3.95, 7.9, { uc: 4.35, w: 6.6, spring: 17.6, rise: 4.7 }],
        [16.97, 14.55, { uc: 7.2, w: 13.4, spring: 17.2, rise: 5.5 }],
        [30.15, 8.1, { uc: 4, w: 7.1, spring: 17.8, rise: 4.8 }],
      ];
      let real = false;
      for (const [x, w, hole] of bays) {
        const back = f.sub(x - w / 2, w).out(-3.35), front = f.sub(x - w / 2, w).out(0.45);
        box(p.stone, back, 0, w, -2, 25, -0.6, -0.05, c);
        if (!photo(back, 0, 24)) {
          gothicGate(p, f.out(-3.35), x, w * 0.8, w > 10 ? 19 : 14, c);
          continue;
        }
        real = true;
        photo(front, 15.6, 26, hole);
        // jambas y bóveda del arco, con su espesor
        const pts = ellipse(hole, 20), curve: [number, number][] = [[pts[0][0], -1], ...pts, [pts[20][0], -1]];
        for (let i = 0; i < curve.length - 1; i++) {
          const [a, q] = curve[i], [b, r] = curve[i + 1], el = Math.hypot(b - a, r - q);
          const nu = (r - q) / el, nv = (a - b) / el;
          quad(p.stone, front.pt(a, q, -3.8), front.pt(b, r, -3.8), front.pt(a, q, 0), front.pt(b, r, 0), [f.dx * nu, nv, f.dz * nu], i && i <= 20 ? dk : c, [0, q / 3, 0, r / 3, 1.2, q / 3, 1.2, r / 3]);
        }
        // paños ciegos a los lados del hueco, bajo la foto
        for (const [a, b] of [[0, pts[0][0]], [pts[20][0], w]]) panel(p.stone, front, a, b, -1, 15.6, 0, c);
      }
      if (!real) return;
      for (const x of [8.78, 25.17, 35.1]) {
        // machones escalonados: la foto en el frente y agujas arriba
        box(p.stone, f, x - 0.95, x + 0.95, -2, 26, -0.5, 1.4, c);
        box(p.trim, f, x - 1.15, x + 1.15, -2, 1.6, 0, 1.65, lt);
        if (!photo(f.sub(x - 0.95, 1.9).out(1.45), 0, 26)) for (const v of [3, 9, 15, 21]) box(p.carved, f, x - 0.6, x + 0.6, v, v + 3.6, 1.4, 1.5, lt);
        for (const [d, k] of [[1, 5.5], [-0.6, 8]]) { const [a, b, e] = f.pt(x, 26, d); pinnacleAt(p.stone, a, b, e, k, lt); }
      }
      // cornisa, antepecho calado y gárgolas
      const top = f.sub(0, 36).out(0.5);
      box(p.trim, top, 0, 36, 25.9, 26.3, -1, 0.35, lt, true);
      balustrade(p.trim, top, 26.3, lt, { every: 4.1, finial: 'ball', h: 1.2 });
      for (let i = 0; i < 9; i++) { const u = 1.5 + i * 4.1; box(p.trim, top, u - 0.12, u + 0.12, 25.5, 25.8, 0, 1.5, lt, true); }
      // hastial de la nave mayor, sobre el arco central: tres ventanas, frontón y crestería
      const g = f.sub(10.6, 12.8).out(-2.4), m = g.len / 2;
      box(p.stone, g, 0, g.len, 25, h > 30 ? 38 : 34, -1, 0, c);
      for (const [u, w, k] of [[m - 3, 1.7, 4], [m, 2.2, 4.6], [m + 3, 1.7, 4]]) windowAt(p, g, u, 28.6, w, k, lt, { kind: 'round', lights: 2, frame: 0.35 });
      for (const u of [m - 2, m + 2]) { disc(p.trim, g, u, 34.4, 0.75, 0.16, lt, 14); disc(p.plain, g, u, 34.4, 0.5, 0.2, INK.dark, 14); }
      box(p.trim, g, -0.3, g.len + 0.3, 36.2, 36.7, -0.5, 0.5, lt, true);
      gable(p.stone, g, 0, g.len, 36.7, 4.4, -1, 0.1, c);
      windowAt(p, g, m, 37.6, 0.8, 1.4, lt, { kind: 'round', frame: 0.25 });
      for (const s of [-1, 1]) {
        // cubos con aguja a cada lado
        const [a, b, e] = g.pt(m + s * (m + 0.9), 25, 0.2);
        lathe(p.stone, a, b, e, [[1.25, 0], [1.25, 11.4], [1.5, 11.6], [1.5, 12.1], [1.1, 12.3]], 10, c);
        pinnacleAt(p.trim, a, b + 12.2, e, 6, lt);
      }
      const [a, b, e] = g.pt(m, 41, -0.4);
      pinnacleAt(p.trim, a, b, e, 3, lt);
    },
    extra: (p, solids, site, color) => {
      // Puerta de Ramos, a la plaza de Anaya (la del astronauta)
      const n = site.facadeToward(solids, -165, 400);
      if (n) gothicGate(p, n.f, n.f.len * 0.42, 7, Math.min(16, n.h - 1), color);
      // cimborrio: tambor de grandes huecos entre columnas pareadas, cúpula de gajos de plomo y linterna
      const lt = shade(color, 1.07), lead = '#6d6052';
      for (const s of solids) {
        const [x, z] = boxCenter(s), { h: H, m, rs } = s.bd;
        // agujas de los machones que el mapa deja en prismas sin remate
        if (m === 26 && !rs && x < -214) pinnacleAt(p.stone, x, s.eave, z, 5, lt, 0.6);
        if (H < 47 || Math.hypot(x + 161.7, z - 483.9) > 11) continue;
        if (H === 47) for (const { f, h } of site.faces(s)) {
          box(p.trim, f, -0.1, f.len + 0.1, h - 0.4, h, -0.3, 0.7, lt, true);
          balustrade(p.trim, f.out(0.55), h, lt, { every: 3.2, finial: 'none', h: 1.1 });
        }
        else if (H === 68) {
          site.faces(s).forEach(({ f, h }, i) => {
            const c = mid(f);
            if (i % 2) windowAt(p, f, c, 1.7, 2.3, 7.4, lt, { kind: 'round', frame: 0.32, lights: 3 });
            else for (const t of [-1, 1]) {
              box(p.trim, f, c + t * 0.85 - 0.5, c + t * 0.85 + 0.5, 0, 1.5, 0, 0.85, lt);
              column(p.trim, f, c + t * 0.85, 0.42, 1.5, 9.2, 0.34, lt, 8);
              box(p.carved, f, c + t * 0.85 - 0.45, c + t * 0.85 + 0.45, 9.2, 10, 0, 0.85, lt);
            }
            box(p.stone, f, 0, f.len, 10, 10.9, 0, i % 2 ? 0.3 : 0.75, color);
            box(p.trim, f, -0.2, f.len + 0.2, h - 0.75, h, -0.3, 1.05, lt, true);
            balustrade(p.trim, f.out(0.9), h, lt, { every: 3.2, finial: 'none', h: 1.2 });
          });
          ribbedDome(p, x, s.eave, z, 8.3, 9.8, 32, lead, shade(lead, 0.82), 0.2);
        } else if (H === 73) {
          lanternAt(p, x, s.y0, z, 1.6, s.eave - s.y0, 8, shade(lead, 1.15));
          lathe(p.stone, x, s.eave, z, [...domeProfile(1.7, 1.5, 4).slice(0, 4), [0.4, 1.6], [0.7, 2.1], [0.25, 2.6], [0.5, 3.1], [0, 3.6]], 10, lead);
        } else if (H === 52.5) {
          // cubillos de las esquinas, con su balconcillo
          lathe(p.trim, x, s.y0 + 6.2, z, [[1.1, 0], [1.6, 0.6], [1.6, 0.8], [1.5, 0.8], [1.5, 1.7], [1.65, 1.7], [1.65, 1.85], [1.1, 1.85]], 12, lt);
          lanternAt(p, x, s.y0 + 7.6, z, 1.12, 2.6, 6, lt);
        }
      }
    },
  },
  {
    // la torre de las campanas (cotas de OSM; dibujo, de las fotos de Paul Maeyaert)
    of: /^catedral vieja$/i,
    bare: (s) => s.bd.h >= 45 && boxCenter(s)[0] < -225,
    extra: (p, solids, site, color) => {
      const lt = shade(color, 1.07), dk = shade(color, 0.86);
      for (const s of solids) {
        const [x, z] = boxCenter(s), { h: H, m } = s.bd;
        if (x > -225 || H < 45) continue;
        const y = (v: number) => s.y0 + v - m;
        // el Catastro parte la cara sur en cinco trozos alineados: se viste entera
        const south = new Frame(-231.6, 496.4, -0.9517, -0.3073, s.y0, 16.9);
        if (m < 1) for (const { f, h, hole } of [...site.faces(s), { f: south, h: H, hole: false }]) {
          // caña lisa: impostas, recuadros ciegos y cornisa sobre ménsulas; al oeste, el reloj y el escudo
          box(p.trim, f, -0.5, f.len + 0.5, h - 0.7, h, -0.3, 0.95, lt, true);
          box(p.trim, f, 0, f.len, h - 2.3, h - 2, 0, 0.2, lt);
          for (const v of [18.4, 26, 33.6]) box(p.trim, f, 0, f.len, v - 0.18, v + 0.18, 0, 0.25, lt);
          if (hole || f.len < 14) continue;
          for (let i = 0; i < 6; i++) { const u = (f.len * (i + 0.5)) / 6; box(p.trim, f, u - 0.42, u + 0.42, h - 1.9, h - 0.7, 0, 0.7, lt); }
          const c = mid(f), west = f.nx < -0.8;
          const blind = (u: number, v: number, w: number, k: number) => {
            panel(p.stone, f, u - w / 2, u + w / 2, v, v + k, 0.02, dk);
            for (const t of [-1, 1]) box(p.trim, f, u + (t * w) / 2 - 0.16, u + (t * w) / 2 + 0.16, v - 0.16, v + k + 0.16, 0, 0.14, lt);
            for (const q of [v, v + k]) box(p.trim, f, u - w / 2, u + w / 2, q - 0.16, q + 0.16, 0, 0.14, lt);
          };
          for (const t of [-1, 1]) { blind(c + t * 3.4, 10, 1.7, 4.4); blind(c + t * 3.3, 36.6, 1.6, 4); }
          blind(c, 20.2, 8.4, 4.4);
          if (!west) continue;
          box(p.trim, f, c - 1.9, c + 1.9, 34.3, 38.1, 0, 0.12, lt);
          clock(p, f.out(0.1), c, 36.2, 1.45, lt);
          crownedShield(p, f, c, 29.7, 1.3, lt);
        } else if (H < 60) for (const { f, h } of site.faces(s)) {
          // cuerpo de campanas: tres huecos por cara entre pilastras
          const c = mid(f);
          for (const t of [-1, 0, 1]) {
            windowAt(p, f, c + t * 3.4, 1.7, 1.75, 4.9, lt, { kind: 'round', frame: 0.35, glass: INK.dark });
            bell(p.plain, f, c + t * 3.4, 3.4, 0.25, 0.62);
            if (t) { coatOfArms(p.trim, f, c + t * 3.4, 8.7, 0.7, lt); box(p.trim, f, c + t * 3.4 - 1.1, c + t * 3.4 + 1.1, 7.5, 7.75, 0, 0.35, lt); }
          }
          disc(p.trim, f, c, 8.7, 1, 0.16, lt, 16);
          disc(p.stone, f, c, 8.7, 0.72, 0.2, dk, 16);
          for (const u of [0.7, c - 5.1, c - 1.7, c + 1.7, c + 5.1, f.len - 0.7]) {
            box(p.stone, f, u - 0.36, u + 0.36, 0, 9.9, 0, 0.3, color);
            box(p.carved, f, u - 0.46, u + 0.46, 9.9, 10.6, 0, 0.42, lt);
            box(p.trim, f, u - 0.3, u + 0.3, 10.95, 11.4, 0, 0.8, lt);
          }
          box(p.trim, f, 0, f.len, 10.6, 10.95, 0, 0.45, lt);
          box(p.trim, f, -0.6, f.len + 0.6, h - 0.6, h, -0.3, 1, lt, true);
          balustrade(p.trim, f.out(1.1), 0, lt, { every: 3.9, finial: 'none', h: 1.3 });
          balustrade(p.trim, f.out(0.8), h, lt, { every: 3.9, finial: 'none', h: 1.3 });
        } else if (H === 70) for (const { f, h } of site.faces(s)) {
          // ochavo: un hueco con su campana en cada lado ancho y pilastras en las esquinas
          const c = mid(f);
          if (f.len > 4) {
            windowAt(p, f, c, 2.4, 1.9, 5.9, lt, { kind: 'round', frame: 0.3, balcony: true, glass: INK.dark });
            bell(p.plain, f, c, 4.4, 0.3, 0.8);
            coatOfArms(p.trim, f, c, 9.6, 0.6, lt);
          }
          for (const u of [0.35, f.len - 0.35]) { box(p.stone, f, u - 0.35, u + 0.35, 0, 9.4, 0, 0.35, color); box(p.carved, f, u - 0.45, u + 0.45, 9.4, 10.4, 0, 0.5, lt); }
          box(p.trim, f, 0, f.len, 11, 11.4, 0, 0.5, lt);
          box(p.trim, f, -0.3, f.len + 0.3, h - 0.5, h, -0.3, 0.9, lt, true);
          balustrade(p.trim, f.out(0.7), h, lt, { every: 4.8, finial: 'ball', h: 1.2 });
        } else if (H === 77) crocketed(p, x, s.eave, z, 1, 10, lt);
        else if (H === 81) {
          ribbedDome(p, x, s.eave, z, 5.25, 9.2, 8, shade(color, 0.8), lt, 0.42);
        } else if (H === 84) lanternAt(p, x, y(m), z, 2.1, 5, 8, lt);
        else if (H === 91) for (let k = 0; k < 6; k++) lathe(p.trim, x, y(m) + k * 0.85, z, [[0.62 - k * 0.06, 0], [0.92 - k * 0.09, 0.2], [0.6 - k * 0.06, 0.4]], 8, lt);
      }
    },
  },
  {
    // muros casi ciegos, galería corrida bajo la crestería y torres con miradores de tres arcos y balaustrada
    of: /^palacio de monterrey$/i,
    bare: true,
    extra: (p, solids, site, color) => {
      const lt = shade(color, 1.06);
      for (const s of solids) for (const a of site.faces(s)) {
        if (a.hole || a.f.len < 3) continue;
        const { f, h, from } = a, high = s.bd.h > 15.5, top = high ? 4 : 3.2;
        cresting(p.trim, f, h + 0.4, lt, 1.5, high ? 2 : 1.6);
        if (h - from > 5 && f.len > 5) {
          if (high && f.len < 14) {
            gallery(p, f, 0.9, f.len - 0.9, h - top, h - 0.6, lt, 2.4);
            balustrade(p.trim, f.sub(0.9, f.len - 1.8), h - top, lt, { h: 0.8, every: 2.4, finial: 'none', d: 0.12 });
          } else gallery(p, f, 0.4, f.len - 0.4, h - top, h - 0.6, lt, 1.9);
        }
        // un zócalo, dos impostas y muy pocas ventanas
        if (from > 1) continue;
        const body = h - top, n = Math.max(1, Math.round(f.len / 6.5));
        for (const v of [body * 0.5, body - 0.1]) box(p.stone, f, 0, f.len, v - 0.12, v + 0.12, 0, 0.22, lt);
        box(p.stone, f, 0, f.len, 0, 0.9, 0, 0.14, shade(color, 0.85));
        for (let i = 0; i < n; i++) {
          const u = (f.len * (i + 0.5)) / n;
          windowAt(p, f, u, body * 0.2, 1.1, Math.min(1.7, body * 0.2), lt, { grille: true, frame: 0.2 });
          windowAt(p, f, u, body * 0.5 + 0.25, 1.2, Math.min(2.5, body * 0.36), lt, { balcony: true, frame: 0.2 });
        }
        if (high && f.len < 14) for (const u of [0.9, f.len - 0.9]) coatOfArms(p.stone, f, u, body - 1.6, 0.7, lt);
      }
    },
    facade: (p, f, _h, c) => { portal(p, f, mid(f), c, { w: 2.6, h: 4.4, kind: 'flat', shield: true }); },
  },
  {
    of: /^casa lis$/i,
    toward: [-232, 690],
    facade: (p, f, h, c) => {
      // sobre un muro de contención con balaustrada, dos pisos de galería de hierro y vidrio con un mirador en el centro
      const H = Math.min(14, h - 0.6), base = 4.2, w = f.len * 0.97, u0 = (f.len - w) / 2, u = mid(f), lt = shade(c, 1.06);
      const iron = '#26332f', green = '#3f6a50', panes = ['#7f9aa0', '#8fa9ad', '#748f97'], floor = (H - base) / 2, d = 1;
      box(p.stone, f, u0 - 0.4, u0 + w + 0.4, 0, base, 0, 2.4, c);
      const wall = f.sub(u0 - 0.4, w + 0.8).out(2.2);
      for (const [a, b] of [[0, wall.len / 2 - 2.6], [wall.len / 2 + 2.6, wall.len]]) balustrade(p.stone, wall.sub(a, b - a), base, lt, { every: 4, finial: 'ball', d: -0.1, h: 0.95, finialH: 0.6 });
      const bays = (a: number, b: number, v0: number, v1: number, q: number) => {
        const n = Math.max(1, Math.round((b - a) / 2.9)), s = (b - a) / n;
        for (let i = 0; i < n; i++) {
          const x = a + i * s;
          panel(p.plain, f, x, x + s, v0, v1, q, panes[i % 3]);
          panel(p.plain, f, x, x + s, v0, v0 + 0.95, q + 0.03, green);
          panel(p.plain, f, x, x + s, v1 - 0.75, v1, q + 0.03, '#56806c');
          for (let k = 1; k < 5; k++) panel(p.plain, f, x + (k * s) / 5 - 0.03, x + (k * s) / 5 + 0.03, v0 + 0.95, v1, q + 0.05, iron);
          surround(p.plain, f, { uc: x + s / 2, w: s * 0.86, v0: v1 - 0.9, vs: v1 - 0.6, kind: 'segment' }, 0.08, q, q + 0.08, iron, 8);
        }
        for (let i = 0; i <= n; i++) box(p.plain, f, a + i * s - 0.1, a + i * s + 0.1, v0, v1, 0, q + 0.16, iron);
        box(p.plain, f, a - 0.1, b + 0.1, v1 - 0.2, v1 + 0.12, 0, q + 0.32, iron);
        box(p.plain, f, a - 0.1, b + 0.1, v0 + 0.9, v0 + 1, 0, q + 0.12, iron);
      };
      const m = Math.min(3.4, w * 0.16);
      for (const v0 of [base, base + floor]) { bays(u0, u - m, v0, v0 + floor, d); bays(u + m, u0 + w, v0, v0 + floor, d); }
      // mirador central, volado sobre el arco oscuro de la entrada
      bays(u - m, u + m, base + floor, H + 0.5, d + 1.5);
      panel(p.plain, f, u - m, u + m, base, base + floor, 0.4, INK.dark);
      surround(p.plain, f, { uc: u, w: m * 1.75, v0: base, vs: base + floor * 0.35, kind: 'round' }, 0.25, d, d + 1.4, iron, 14);
      for (const s of [-1, 1]) column(p.plain, f, u + s * (m - 0.2), d + 1.2, base, base + floor, 0.12, iron, 8);
      for (const right of [false, true]) {
        panel(p.plain, f.side(right ? u + m : u - m, right, d, 1.5), 0, 1.5, base + floor, H + 0.5, 0, panes[0]);
        panel(p.plain, f.side(right ? u0 + w : u0, right, 0, d), 0, d, base, H, 0, panes[1]);
      }
      // escalinata doble
      for (let i = 0; i < 9; i++) box(p.stone, f, u - 2.4 - (8 - i) * 0.4, u + 2.4 + (8 - i) * 0.4, 0, ((i + 1) * base) / 9, 2.4, 4.8 - i * 0.26, shade(c, 0.95));
    },
  },
  {
    of: /^colegio de anaya$/i,
    toward: [-165, 415],
    facade: (p, f, h, c) => {
      // pórtico gigante de cuatro columnas con frontón, y balaustrada con el escudo en lo alto
      const u = mid(f), lt = shade(c, 1.06);
      portico(p, f, u, Math.min(17, f.len * 0.5), Math.min(13.5, h * 0.68), c, 4, 3.4);
      coatOfArms(p.trim, f, u, Math.min(13.5, h * 0.68) + 5.6, 1, lt);
    },
    extra: (p, solids, site, color) => {
      // cada cuerpo lleva su balaustrada a la altura de su propio alero
      for (const s of solids) for (const a of site.faces(s)) {
        if (!a.hole && a.f.len > 5 && a.h > 14 && a.h - a.from > 4) balustrade(p.stone, a.f, a.h, shade(color, 1.06), { every: 5, finial: 'pinnacle', finialH: 1.8, d: 0.3 });
      }
    },
  },
  {
    // La Salina: cuatro grandes arcos en planta baja y galería alta
    of: /^palacio de la salina$/i,
    street: /san pablo/i,
    facade: (p, f, h, c) => {
      const lt = shade(c, 1.06), n = Math.max(3, Math.min(5, Math.round(f.len / 5)));
      gallery(p, f, 0.4, f.len - 0.4, 0, 6.4, lt, (f.len - 0.8) / n);
      for (let i = 1; i < n; i++) disc(p.stone, f, 0.4 + ((f.len - 0.8) * i) / n, 5.2, 0.6, 0.34, lt, 14);
      cresting(p.trim, f, h + 0.3, lt);
    },
  },
  {
    of: /^mercado central de abastos$/i,
    extra: (p, solids, _site, _c) => {
      // linterna corrida sobre la cumbrera
      const s = solids[0];
      if (!s) return;
      const [x, z] = boxCenter(s), r = 7.5, h = s.top - s.eave + 1.6;
      lathe(p.plain, x, s.eave, z, [[r, 0], [r, h]], 8, '#8fa9ae', Math.PI / 8);
      lathe(p.tiles, x, s.eave + h, z, [[r + 0.8, -0.1], [0.4, 3.2], [0, 3.6]], 8, '#bf7a5c', Math.PI / 8);
    },
  },
  {
    // cúpula rebajada de la sala mayor
    of: /^palacio de congresos/i,
    extra: (p, solids) => {
      const s = solids.filter((q) => q.bd.r.length > 100)[0] ?? solids[0];
      if (!s) return;
      const [x, z] = boxCenter(s);
      lathe(p.roof, x, s.top - 0.2, z, domeProfile(13, 4.5, 6), 24, '#d9cdb4');
    },
  },
  {
    of: /^iglesia de la purísima$/i,
    toward: [-235, 10],
    facade: (p, f, h, c) => {
      const u = mid(f);
      const top = portal(p, f, u, c, { w: 3, h: 6, orders: 2, columns: 2, pediment: true });
      windowAt(p, f, u, top + 1, 2, 3, shade(c, 1.06), { head: 'pediment' });
      if (h > 14) belfryWall(p, f, u, h + 0.6, 6, 4, 2, c);
    },
    extra: (p, solids, _s, c) => { const s = solids[0]; if (s) { const [x, z] = boxCenter(s); domeAt(p, x, s.eave + 2, z, 6.2, 11, c, true); } },
  },
  {
    of: /^iglesia de san juan de sahagún$/i,
    street: /toro/i,
    facade: (p, f, _h, c) => {
      const u = mid(f);
      portal(p, f, u, c, { w: 2.6, h: 5.2, orders: 4, kind: 'round' });
      const [x, , z] = f.pt(u, 0, -3.6);
      tower(p, x, z, f.y0, 7, 30, c, { spire: 17, dx: f.dx, dz: f.dz });
    },
  },
  { of: /^casa de las muertes$/i, facade: (p, f, h, c) => { const u = mid(f); portal(p, f, u, c, { w: 2, h: 3.6, kind: 'flat' }); plateresque(p, f, u - 2.2, u + 2.2, 4.2, Math.min(10, h), c, motifs(3, 2)); } },
  { of: /arzobispo fonseca$/i, facade: (p, f, h, c) => { const u = mid(f); portal(p, f, u, c, { w: 3, h: 5, columns: 2 }); plateresque(p, f, u - 3.4, u + 3.4, 6.6, Math.min(h + 1.5, 13), c, motifs(3, 2)); } },
  { of: /^escuelas menores$/i, toward: [-316, 376], facade: (p, f, h, c) => { const u = mid(f); for (const s of [-1, 1]) portal(p, f, u + s * 1.7, c, { w: 2.4, h: 4 }); plateresque(p, f, u - 3.6, u + 3.6, 4.7, Math.min(h, 7.4), c, motifs(3, 1)); cresting(p.trim, f, h + 0.3, shade(c, 1.06), 1.5, 1.7); } },
  { of: /dueñas$/i, facade: (p, f, h, c) => { const u = mid(f); portal(p, f, u, c, { w: 2.8, h: 5, orders: 2, columns: 1 }); plateresque(p, f, u - 3, u + 3, 6.4, Math.min(h, 11), c, motifs(3, 2)); } },
  { of: /sancti spiritus$/i, facade: (p, f, h, c) => { const u = mid(f); portal(p, f, u, c, { w: 2.8, h: 5, orders: 2 }); plateresque(p, f, u - 3.4, u + 3.4, 6.2, Math.min(h, 14), c, motifs(5, 3)); } },
  { of: /^real colegio del espíritu santo$/i, street: /compañía|serranos/i, facade: (p, f, _h, c) => portal(p, f, mid(f), c, { w: 3, h: 5.5, columns: 2, pediment: true, shield: true }) },
  { of: /^iglesia de san martín$/i, facade: (p, f, h, c) => { portal(p, f, mid(f), c, { w: 2.2, h: 4.4, orders: 5 }); if (h > 7) clock(p, f, mid(f), 7.2, 0.9, c); } },
  { of: /^torre del clavero$/i, extra: (p, solids, site, c) => {
    // garitas del remate: labra bajo cada una y almenado
    for (const s of solids) for (const a of site.faces(s)) if (!a.hole && a.h > 18 && a.f.len > 2) box(p.stone, a.f, 0, a.f.len, a.h - 1.2, a.h - 0.8, 0, 0.35, shade(c, 1.06));
  } },
];

/** Volúmenes que el Catastro cuenta como edificio y no lo son: la escalinata del Palacio de Anaya. */
export const NOT_BUILDINGS: readonly [number, number][] = [[-129, 392]];

/** Portada gótica: arco grande con arquivoltas, tapiz de tracería, doble puerta y gablete con pináculos. */
function gothicGate(p: Paints, f: Frame, u: number, w: number, h: number, color: string) {
  const lt = shade(color, 1.07), spring = h - w * 0.5 - 1;
  for (let i = 0; i < 3; i++) surround(p.stone, f, { uc: u, w: w - i * 0.7, v0: 0, vs: spring, kind: 'round' }, 0.38, 0, 1.7 - i * 0.45, i % 2 ? color : lt, 16);
  plateresque(p, f, u - w / 2 + 1, u + w / 2 - 1, 5.6, spring + 0.6, color, motifs(3, Math.max(1, Math.round((spring - 5) / 3))));
  for (const s of [-1, 1]) {
    portal(p, f, u + (s * w) / 5.2, color, { w: w * 0.24, h: 4.6, kind: 'segment' });
    const c = u + s * (w / 2 + 0.8);
    box(p.stone, f, c - 0.55, c + 0.55, 0, h + 1, 0, 1.9, color);
    const [x, y, z] = f.pt(c, h + 1, 0.95);
    pinnacleAt(p.stone, x, y, z, 3.6, lt);
  }
  box(p.stone, f, u - w / 2 - 1, u + w / 2 + 1, h, h + 0.5, 0, 1.9, lt);
  cresting(p.trim, f.sub(u - w / 2, w).out(1.8), h + 0.5, lt, 1.4, 1.2);
}

function boxCenter(s: Solid): [number, number] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < s.outer.length; i += 2) {
    x0 = Math.min(x0, s.outer[i]); x1 = Math.max(x1, s.outer[i]);
    z0 = Math.min(z0, s.outer[i + 1]); z1 = Math.max(z1, s.outer[i + 1]);
  }
  return [(x0 + x1) / 2, (z0 + z1) / 2];
}

/** Portada genérica de un edificio singular sin receta: la variante sale de su nombre, estable entre recargas. */
export function genericEntrance(p: Paints, f: Frame, h: number, color: string, church: boolean, seed: number, tight = false) {
  const k = hash(seed), u = mid(f);
  if (church) {
    portal(p, f, u, color, { w: 2.2, h: Math.min(4.6, h * 0.5), orders: tight ? 2 : 2 + Math.floor(k * 3), columns: k > 0.6 && !tight ? 1 : 0, pediment: k > 0.6 });
    if (h > 6) belfryWall(p, f, u, h + 0.3, Math.min(5, f.len * 0.6), 2.8, k > 0.4 ? 2 : 1, color);
  } else portal(p, f, u, color, { w: 2.4, h: Math.min(4, h * 0.55), kind: k < 0.6 ? 'round' : 'flat', columns: k < 0.4 && !tight ? 1 : 0, pediment: k < 0.2, shield: h > 8 });
}

/** Puente de fábrica: arcos con espesor, tajamares y tímpanos bajo el tablero. */
export function bridgeArches(
  p: Paints, f: Frame, w: number, spans: number, deckY: (u: number) => number, ground: (x: number, z: number) => number,
  o: { pier: number; color: string; iron?: boolean },
) {
  const span = f.len / spans;
  for (let i = 0; i < spans; i++) {
    const uc = (i + 0.5) * span, top = Math.min(deckY(uc - span / 2), deckY(uc), deckY(uc + span / 2)) - 0.5;
    const [x, , z] = f.pt(uc, 0, 0);
    const low = ground(x, z) - 1.5, h = top - low;
    if (h < 2.2) continue;
    const g = new Frame(f.ax, f.az, f.dx, f.dz, low, f.len);
    const open = span - o.pier, rise = o.iron ? Math.min(h * 0.5, open * 0.16) : Math.min(open / 2, h - 0.7);
    // si no cabe el medio punto, arco rebajado
    const kind = open / 2 <= h - 0.7 ? 'round' : 'segment';
    if (o.iron) {
      ironSpan(p, g, uc, open, h, rise, w, o.color);
      for (const s of [-1, 1]) box(p.stone, g, uc + (s * span) / 2 - o.pier / 2, uc + (s * span) / 2 + o.pier / 2, 0, h, -w / 2 - 0.6, w / 2 + 0.6, '#cbbd9f', true);
      continue;
    }
    const spring = Math.max(0.3, h - 0.7 - (kind === 'round' ? open / 2 : open * 0.22));
    arcadeWall(p.stone, g, uc - span / 2, uc + span / 2, 0, h + 0.4, 1, { pier: o.pier, spring, kind, d0: -w / 2 - 0.2, d1: w / 2 + 0.2, color: o.color, seg: 12 });
    for (const s of [-1, 1]) surround(p.stone, s > 0 ? g.out(w / 2 + 0.2) : reverse(g, uc, w / 2 + 0.2), { uc: s > 0 ? uc : 0, w: open, v0: spring, vs: spring, kind }, 0.55, 0, 0.12, shade(o.color, 1.08), 12);
    // tajamares: cuña aguas arriba y estribo redondeado aguas abajo
    for (const s of [-1, 1]) { const [cx, , cz] = g.pt(uc - span / 2, 0, s * (w / 2 + 0.2)); lathe(p.stone, cx, low, cz, [[o.pier * 0.55, 0], [o.pier * 0.55, spring + open * 0.25], [0, spring + open * 0.25 + 1.4]], s > 0 ? 4 : 10, shade(o.color, 0.96), Math.atan2(f.dz, f.dx)); }
  }
}
const reverse = (g: Frame, uc: number, d: number) => { const [x, , z] = g.pt(uc, 0, -d); return new Frame(x, z, -g.dx, -g.dz, g.y0, 1); };

/** Tramo metálico (Puente de Enrique Estevan): arcos de hierro con montantes. */
function ironSpan(p: Paints, g: Frame, uc: number, w: number, h: number, rise: number, width: number, color: string) {
  const n = 14, base = h - rise - 1;
  for (const d of [-width / 2, -width / 6, width / 6, width / 2]) {
    let prev: [number, number] | null = null;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * 2 - 1, u = uc + (t * w) / 2, v = base + rise * (1 - t * t);
      if (prev) {
        const F = g.pt(prev[0], prev[1], d), G = g.pt(u, v, d);
        for (const e of [-0.12, 0.12]) {
          const q = [F, G, [F[0], F[1] + 0.55, F[2]], [G[0], G[1] + 0.55, G[2]]].map((c) => [c[0] + g.nx * e, c[1], c[2] + g.nz * e]);
          const s = Math.sign(e);
          p.plain.tri(q[0], q[1], q[2], [g.nx * s, 0, g.nz * s], color);
          p.plain.tri(q[2], q[1], q[3], [g.nx * s, 0, g.nz * s], color);
        }
      }
      box(p.plain, g, u - 0.07, u + 0.07, v, h, d - 0.07, d + 0.07, color, true);
      prev = [u, v];
    }
    box(p.plain, g, uc - w / 2, uc + w / 2, h - 0.35, h + 0.1, d - 0.15, d + 0.15, color, true);
  }
}

/**
 * Cruz de los Ajusticiados, frente a la desaparecida Puerta del Río: cuatro gradas ochavadas, pedestal cúbico liso, columna de fuste
 * redondo, capitel y cruz de piedra. Las piezas salen de las descripciones publicadas; las medidas son estimadas.
 */
function gallowsCross(p: Paints, f: Frame, x: number, y: number, z: number, stone: string) {
  for (let i = 0; i < 4; i++) lathe(p.stone, x, y, z, [[2 - i * 0.32, i ? i * 0.22 : -0.6], [2 - i * 0.32, (i + 1) * 0.22], [1.68 - i * 0.32, (i + 1) * 0.22]], 8, shade(stone, 0.94 + i * 0.02), Math.PI / 8);
  box(p.stone, f, -0.42, 0.42, 0.88, 1.75, -0.42, 0.42, stone, true);
  // Basa con dos toros, fuste liso y capitel ensanchado con hojas en relieve.
  const dark = shade(stone, 0.81);
  lathe(p.stone, x, y, z, [[0.35, 1.75], [0.35, 1.82], [0.29, 1.86], [0.31, 1.91],
    [0.23, 1.97], [0.21, 4.83], [0.26, 4.85], [0.26, 4.91], [0.24, 4.94],
    [0.34, 5.19], [0.34, 5.26], [0, 5.26]], 16, stone);
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5;
    ballAt(p.stone, x + Math.cos(a) * 0.3, y + 4.97, z + Math.sin(a) * 0.3, 0.1, dark);
  }
  // Brazos de sección cuadrada con florones en los tres extremos.
  box(p.stone, f, -0.115, 0.115, 5.24, 6.42, -0.115, 0.115, stone, true);
  box(p.stone, f, -0.56, 0.56, 5.95, 6.16, -0.115, 0.115, stone, true);
  for (const [u, v] of [[-0.54, 6.05], [0.54, 6.05], [0, 6.39]]) {
    lathe(p.stone, x + u, y + v, z, [[0, -0.16], [0.15, -0.07], [0.16, 0.06], [0, 0.16]], 8, dark);
  }
  for (const side of [-1, 1]) {
    lathe(p.stone, x, y + 5.25, z + side * 0.14, [[0.17, 0], [0.1, 0.45], [0.15, 0.64], [0, 0.72]], 8, dark);
    ballAt(p.stone, x, y + 5.82, z + side * 0.18, 0.11, stone);
  }
}

/** Estatua sobre pedestal, crucero o fuente. */
export function propAt(p: Paints, kind: 'statue' | 'cross' | 'rollo' | 'fountain', x: number, y: number, z: number, seed: number) {
  const f = new Frame(x, z, 1, 0, y, 1).sub(0, 1), stone = '#d5c4a0';
  if (kind === 'fountain') {
    lathe(p.stone, x, y, z, [[2.2, 0], [2.3, 0.6], [2, 0.6], [1.95, 0.4], [0, 0.4]], 14, stone);
    lathe(p.plain, x, y + 0.45, z, [[1.95, 0], [0, 0.01]], 14, '#6fa3ad');
    lathe(p.stone, x, y, z, [[0.3, 0.3], [0.22, 1.5], [0.9, 1.7], [0.85, 1.85], [0.15, 1.8], [0.12, 2.4], [0, 2.6]], 10, stone);
    return;
  }
  if (kind === 'rollo') return gallowsCross(p, f, x, y, z, stone);
  for (const [r, a, b] of [[1.3, 0, 0.2], [1, 0.2, 0.4]]) box(p.stone, f, -r, r, a, b, -r, r, stone, true);
  if (kind === 'cross') {
    column(p.stone, f, 0, 0, 0.4, 3.2, 0.17, stone);
    box(p.stone, f, -0.1, 0.1, 3.2, 4.6, -0.1, 0.1, stone, true);
    box(p.stone, f, -0.5, 0.5, 3.9, 4.1, -0.1, 0.1, stone, true);
    return;
  }
  box(p.stone, f, -0.6, 0.6, 0.4, 2, -0.6, 0.6, stone, true);
  box(p.stone, f, -0.7, 0.7, 2, 2.15, -0.7, 0.7, shade(stone, 1.06), true);
  // figura togada de bronce
  const c = hash(seed) < 0.75 ? INK.bronze : '#cbbd9f', rot = hash(seed + 1) * 6;
  lathe(p.plain, x, y + 2.15, z, [[0.42, 0], [0.34, 0.5], [0.26, 1], [0.36, 1.35], [0.3, 1.5], [0.1, 1.58]], 9, c, rot);
  lathe(p.plain, x, y + 3.7, z, [[0.08, 0], [0.16, 0.12], [0.16, 0.22], [0.1, 0.34], [0, 0.38]], 8, c);
}
