import type { BakedFace, FacadeAtlas } from '../textures';
import { groundY } from '../terrain';
import { Builder, quad } from './builder';
import type { Frame } from './frame';

/**
 * Fachadas fotográficas: qué muros llevan una foto real y qué parte cubre. Donde hay foto, el muro se dibuja con ella y
 * la ficha no pone encima sus ventanas, balcones ni rótulos; en el resto del edificio manda la ficha.
 */
export interface Match { face: BakedFace; ta: number; tb: number; base: number }

/** Hueco de arco rebajado o elíptico: centro, luz, línea de imposta y flecha. */
export interface ArchHole { uc: number; w: number; spring: number; rise: number }

/** Intradós de un hueco, de izquierda a derecha, en [u, v] del paño. */
export const ellipse = ({ uc, w, spring, rise }: ArchHole, seg: number) => Array.from({ length: seg + 1 }, (_, i): [number, number] => {
  const a = Math.PI * (1 - i / seg);
  return [uc + (Math.cos(a) * w) / 2, spring + Math.sin(a) * rise];
});

const CELL = 64;
const cellOf = (n: number) => Math.floor(n / CELL);

/**
 * Busca la foto que cubre el tramo de muro A→B. Las fotos se colocan por posición (a = extremo izquierdo visto desde la
 * calle, b = derecho), no por índice de edificio: así una foto abarca varias partes de un monumento y sobrevive a que se
 * regeneren los datos. El tramo encaja si sus dos extremos están a menos de `tol` m de la recta a-b, dentro de ella, y el
 * muro mira hacia el mismo lado (A→B va de derecha a izquierda vista desde la calle).
 * Devuelve la posición de A y B a lo largo de la foto (0-1) y la cota de su suelo.
 */
export function photoFor(faces: readonly BakedFace[], ax: number, az: number, bx: number, bz: number, tol = 1) {
  return photosFor(faces, ax, az, bx, bz, tol)[0] ?? null;
}

/**
 * Todas las fotos del tramo A→B, ordenadas de abajo arriba: una fachada puede venir en bandas (planta baja y pisos altos
 * sacados de tomas distintas). Si alguna encaja casi exacta, solo cuentan las exactas: los retranqueos de una misma finca
 * pueden distar menos de un metro.
 */
export function photosFor(faces: readonly BakedFace[], ax: number, az: number, bx: number, bz: number, tol = 1): Match[] {
  const exact = tol > 0.05 && faces.length > 1 ? matchPhotos(faces, ax, az, bx, bz, 0.05) : [];
  const found = exact.length ? exact : matchPhotos(faces, ax, az, bx, bz, tol);
  return found.sort((p, q) => p.base - q.base);
}

function matchPhotos(faces: readonly BakedFace[], ax: number, az: number, bx: number, bz: number, tol: number) {
  const len = Math.hypot(bx - ax, bz - az);
  const found: Match[] = [];
  for (const face of faces) {
    const [px, pz] = face.a, [qx, qz] = face.b;
    const w = Math.hypot(qx - px, qz - pz);
    if (w < 0.5) continue;
    const dx = (qx - px) / w, dz = (qz - pz) / w;
    if (((bx - ax) * dx + (bz - az) * dz) / len > -0.95) continue;
    const along = (x: number, z: number) => ((x - px) * dx + (z - pz) * dz) / w;
    const off = (x: number, z: number) => Math.abs((x - px) * dz - (z - pz) * dx);
    const ta = along(ax, az), tb = along(bx, bz);
    const slack = tol / w;
    if (off(ax, az) > tol || off(bx, bz) > tol || Math.min(ta, tb) < -slack || Math.max(ta, tb) > 1 + slack) continue;
    const clamp = (t: number) => Math.min(1, Math.max(0, t));
    const mid = groundY((px + qx) / 2, (pz + qz) / 2);
    // un muro de contención sigue la cuesta: la foto arranca en su punto más bajo
    const foot = face.barrier ? Math.min(mid, groundY(px, pz), groundY(qx, qz)) : mid;
    found.push({ face, ta: clamp(ta), tb: clamp(tb), base: foot + face.base });
  }
  return found;
}

/** ¿Tapa alguna foto la mayor parte de la franja [y0, y1] (cotas absolutas)? */
export function covers(photos: readonly Match[], y0: number, y1: number) {
  const seen = photos.reduce((s, { base, face }) => s + Math.max(0, Math.min(y1, base + face.height) - Math.max(y0, base)), 0);
  return seen > (y1 - y0) * 0.5;
}

export class PhotoWalls {
  /** Lo que se dibuja con cada lámina. */
  readonly pages: { atlas: NonNullable<FacadeAtlas>; builder: Builder }[];
  /** Fotos con balcones que han encontrado su muro, y la cota de su base. */
  readonly placed = new Map<BakedFace, number>();
  private readonly barriers = new Map<string, BakedFace[]>();
  private readonly cells = new Map<string, BakedFace[]>();
  private readonly builders = new Map<BakedFace, Builder>();

  constructor(atlases: readonly NonNullable<FacadeAtlas>[]) {
    this.pages = atlases.map((atlas) => ({ atlas, builder: new Builder() }));
    // el punto medio de un muro compatible cae en la caja de la foto ampliada por la tolerancia de photoFor
    for (const { atlas, builder } of this.pages) for (const face of atlas.faces) {
      const [x, z] = face.a, [u, v] = face.b;
      if (Math.hypot(x - u, z - v) > 256 || Math.max(Math.abs(x), Math.abs(z)) > 1e6) continue;
      this.builders.set(face, builder);
      const cells = face.barrier ? this.barriers : this.cells;
      for (let i = cellOf(Math.min(x, u) - 2); i <= cellOf(Math.max(x, u) + 2); i++) {
        for (let j = cellOf(Math.min(z, v) - 2); j <= cellOf(Math.max(z, v) + 2); j++) {
          const key = `${i},${j}`, l = cells.get(key);
          if (l) l.push(face);
          else cells.set(key, [face]);
        }
      }
    }
  }

  /** Fotos del muro A→B, de abajo arriba. */
  on(ax: number, az: number, bx: number, bz: number): Match[] {
    const near = this.cells.get(`${cellOf((ax + bx) / 2)},${cellOf((az + bz) / 2)}`);
    return near ? photosFor(near, ax, az, bx, bz) : [];
  }

  /** ¿Lleva foto el paño entero `f` entre las alturas v0 y v1 sobre su base? */
  covers(f: Frame, v0: number, v1: number) {
    if (!this.cells.size) return false;
    const [ax, , az] = f.pt(0, 0, 0), [bx, , bz] = f.pt(f.len, 0, 0);
    return covers(this.on(ax, az, bx, bz), f.y0 + v0, f.y0 + v1);
  }

  /** Dibuja la foto sobre el paño `f`, por delante del volumen de una receta. */
  panel(f: Frame, v0: number, v1: number) {
    const [ax, , az] = f.pt(0, 0, 0), [bx, , bz] = f.pt(f.len, 0, 0);
    this.draw(ax, az, bx, bz, f.y0 + v0, f.y0 + v1);
  }

  /** Dibuja la foto del paño `f` (de v0 a v1) con un arco recortado: queda el hueco y se ve lo que haya detrás. */
  arched(f: Frame, v0: number, v1: number, o: ArchHole, seg = 24) {
    const [ax, , az] = f.pt(0, 0, 0), [bx, , bz] = f.pt(f.len, 0, 0);
    const m = this.on(ax, az, bx, bz)[0];
    if (!m) return;
    const { face, ta, tb, base } = m, b = this.builders.get(face)!, n = [f.nx, 0, f.nz], [s0, t0, s1, t1] = face.uv;
    const lo = Math.max(v0, base - f.y0), hi = Math.min(v1, base + face.height - f.y0);
    const uv = (u: number, v: number) => [s0 + (ta + (u / f.len) * (tb - ta)) * (s1 - s0), t0 + ((f.y0 + v - base) / face.height) * (t1 - t0)];
    const piece = (a: [number, number], c: [number, number]) => quad(b, f.pt(a[0], a[1], 0), f.pt(c[0], c[1], 0), f.pt(a[0], hi, 0), f.pt(c[0], hi, 0), n, '#fff',
      [...uv(a[0], a[1]), ...uv(c[0], c[1]), ...uv(a[0], hi), ...uv(c[0], hi)]);
    const pts = ellipse(o, seg);
    piece([0, lo], [pts[0][0], lo]);
    for (let i = 0; i < seg; i++) piece([pts[i][0], Math.max(lo, pts[i][1])], [pts[i + 1][0], Math.max(lo, pts[i + 1][1])]);
    piece([pts[seg][0], lo], [f.len, lo]);
  }

  /**
   * Dibuja las fotos del muro A→B entre las cotas y0 e y1 y devuelve las franjas que quedan sin foto, para que las
   * rellene el material del edificio. En un muro de contención, `offset` es la distancia del eje a la cara y `trim`, lo
   * que se corre cada extremo en el sentido A→B para casar con el tramo vecino.
   */
  draw(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, offset = 0, trim = [0, 0]): [number, number][] {
    const gaps: [number, number][] = [], len = Math.hypot(bx - ax, bz - az);
    const n = [(bz - az) / len, 0, -(bx - ax) / len];
    // En contenciones los datos siguen el eje de OSM. Proyectar en él antes de salir a la cara del muro.
    const near = offset && this.barriers.get(`${cellOf((ax + bx) / 2)},${cellOf((az + bz) / 2)}`);
    const matches = offset ? photosFor(near || [], ax, az, bx, bz, 0.3) : this.on(ax, az, bx, bz);
    const ex = (bx - ax) / len, ez = (bz - az) / len;
    ax += n[0] * offset + ex * trim[0]; az += n[2] * offset + ez * trim[0];
    bx += n[0] * offset + ex * trim[1]; bz += n[2] * offset + ez * trim[1];
    let top = y0;
    for (const { face, ta, tb, base } of matches) {
      const lo = Math.max(top, base), hi = Math.min(y1, base + face.height);
      if (hi - lo < 0.05) continue;
      if (lo - top > 0.05) gaps.push([top, lo]);
      if (face.balconies) this.placed.set(face, base);
      const [u0, v0, u1, v1] = face.uv, uA = u0 + ta * (u1 - u0), uB = u0 + tb * (u1 - u0);
      const v = (y: number) => v0 + ((y - base) / face.height) * (v1 - v0), b = this.builders.get(face)!;
      b.tri([ax, lo, az], [ax, hi, az], [bx, lo, bz], n, '#fff', [uA, v(lo), uA, v(hi), uB, v(lo)]);
      b.tri([bx, lo, bz], [ax, hi, az], [bx, hi, bz], n, '#fff', [uB, v(lo), uA, v(hi), uB, v(hi)]);
      top = hi;
    }
    if (y1 - top > 0.05) gaps.push([top, y1]);
    return gaps;
  }
}
