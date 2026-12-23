import type { Flat } from '../types';
import { Builder, quad, shade } from './builder';

/**
 * Marco de fachada: sistema de coordenadas local de un paño. `u` corre a lo largo del muro, `v` sube desde su base y
 * `d` sale hacia la calle. Todas las piezas del kit se dibujan en un marco, así sirven para cualquier edificio y
 * orientación sin volver a calcular nada.
 */
export class Frame {
  /** Normal hacia la calle. */
  readonly nx: number;
  readonly nz: number;
  constructor(
    readonly ax: number, readonly az: number,
    readonly dx: number, readonly dz: number,
    readonly y0: number, readonly len: number,
  ) {
    this.nx = dz;
    this.nz = -dx;
  }

  /** Marco del lado i de un anillo ya orientado hacia la calle. */
  static ofEdge(ring: Flat, i: number, y0: number) {
    const j = (i + 1) % (ring.length / 2);
    const ax = ring[i * 2], az = ring[i * 2 + 1], ex = ring[j * 2] - ax, ez = ring[j * 2 + 1] - az;
    const len = Math.hypot(ex, ez) || 1e-6;
    return new Frame(ax, az, ex / len, ez / len, y0, len);
  }

  pt(u: number, v: number, d: number): [number, number, number] {
    return [this.ax + this.dx * u + this.nx * d, this.y0 + v, this.az + this.dz * u + this.nz * d];
  }

  /** El mismo paño movido d m hacia la calle. */
  out(d: number) {
    return new Frame(this.ax + this.nx * d, this.az + this.nz * d, this.dx, this.dz, this.y0, this.len);
  }

  /** Un tramo del paño, con su propio origen. */
  sub(u0: number, len: number, v = 0) {
    return new Frame(this.ax + this.dx * u0, this.az + this.dz * u0, this.dx, this.dz, this.y0 + v, len);
  }

  /** Marco perpendicular que sale hacia la calle desde el punto u (para costados de pórticos). */
  side(u: number, right: boolean, d0: number, depth: number) {
    const s = right ? -1 : 1;
    const [x, , z] = this.pt(u, 0, right ? d0 + depth : d0);
    return new Frame(x, z, this.nx * s, this.nz * s, this.y0, depth);
  }
}

/** Metros de sillería por repetición de textura (ver tex.ashlar). */
const S = 3;

/** Rectángulo de frente. */
export function panel(b: Builder, f: Frame, u0: number, u1: number, v0: number, v1: number, d: number, color: string) {
  quad(b, f.pt(u0, v0, d), f.pt(u1, v0, d), f.pt(u0, v1, d), f.pt(u1, v1, d), [f.nx, 0, f.nz], color,
    [u0 / S, v0 / S, u1 / S, v0 / S, u0 / S, v1 / S, u1 / S, v1 / S]);
}

/** Caja pegada al muro, de d0 a d1. La cara de atrás solo si `back`. */
export function box(
  b: Builder, f: Frame, u0: number, u1: number, v0: number, v1: number, d0: number, d1: number, color: string, back = false,
) {
  panel(b, f, u0, u1, v0, v1, d1, color);
  const h0 = v0 / S, h1 = v1 / S, t = (d1 - d0) / S;
  for (const [u, s] of [[u0, -1], [u1, 1]]) {
    quad(b, f.pt(u, v0, d0), f.pt(u, v0, d1), f.pt(u, v1, d0), f.pt(u, v1, d1), [f.dx * s, 0, f.dz * s], color, [0, h0, t, h0, 0, h1, t, h1]);
  }
  const uv = [u0 / S, 0, u1 / S, 0, u0 / S, t, u1 / S, t];
  quad(b, f.pt(u0, v1, d0), f.pt(u1, v1, d0), f.pt(u0, v1, d1), f.pt(u1, v1, d1), [0, 1, 0], color, uv);
  if (v0 > 0.05) quad(b, f.pt(u0, v0, d0), f.pt(u1, v0, d0), f.pt(u0, v0, d1), f.pt(u1, v0, d1), [0, -1, 0], shade(color, 0.75), uv);
  if (back) quad(b, f.pt(u0, v0, d0), f.pt(u1, v0, d0), f.pt(u0, v1, d0), f.pt(u1, v1, d0), [-f.nx, 0, -f.nz], color, [u0 / S, h0, u1 / S, h0, u0 / S, h1, u1 / S, h1]);
}

export type ArchKind = 'flat' | 'round' | 'pointed' | 'segment';

/** Alto del arco sobre la línea de imposta, para un vano de ancho w. */
export const archRise = (kind: ArchKind, w: number) =>
  kind === 'flat' ? 0 : kind === 'round' ? w / 2 : kind === 'segment' ? w * 0.22 : w * 0.866;

/** Puntos [u, v] del intradós, de izquierda a derecha, con u relativo al centro y v a la imposta. */
export function archPoints(kind: ArchKind, w: number, seg = 10): [number, number][] {
  const r = w / 2;
  if (kind === 'flat') return [[-r, 0], [r, 0]];
  const out: [number, number][] = [];
  if (kind === 'round') {
    for (let i = 0; i <= seg; i++) { const a = Math.PI * (1 - i / seg); out.push([Math.cos(a) * r, Math.sin(a) * r]); }
  } else if (kind === 'segment') {
    const h = archRise(kind, w), R = (r * r + h * h) / (2 * h), a0 = Math.asin(r / R);
    for (let i = 0; i <= seg; i++) { const a = -a0 + (2 * a0 * i) / seg; out.push([Math.sin(a) * R, Math.cos(a) * R - (R - h)]); }
  } else {
    // ojival equilátero: dos arcos de radio w centrados en los arranques
    const half = Math.max(2, seg >> 1);
    for (let i = 0; i <= half; i++) { const a = (Math.PI / 3) * (i / half); out.push([r - Math.cos(a) * w, Math.sin(a) * w]); }
    for (let i = half - 1; i >= 0; i--) { const a = (Math.PI / 3) * (i / half); out.push([Math.cos(a) * w - r, Math.sin(a) * w]); }
  }
  return out;
}

/** Vano: centro uc, ancho w, base v0, imposta vs. */
export interface Opening { uc: number; w: number; v0: number; vs: number; kind: ArchKind }

/** Rellena un vano (vidrio, sombra o madera). */
export function fill(b: Builder, f: Frame, o: Opening, d: number, color: string, seg = 10) {
  panel(b, f, o.uc - o.w / 2, o.uc + o.w / 2, o.v0, o.vs, d, color);
  const pts = archPoints(o.kind, o.w, seg);
  if (pts.length < 3) return;
  const n = [f.nx, 0, f.nz];
  const c = f.pt(o.uc, o.vs, d);
  for (let i = 0; i < pts.length - 1; i++) {
    const p = f.pt(o.uc + pts[i][0], o.vs + pts[i][1], d), q = f.pt(o.uc + pts[i + 1][0], o.vs + pts[i + 1][1], d);
    quad(b, c, q, p, p, n, color, [0, 0, 0.3, 0.3, 0, 0.3, 0, 0.3]);
  }
}

/** Recercado de un vano: banda de ancho t que sobresale hasta d1. `soffit`: con su intradós (en relieves finos no se ve). */
export function surround(b: Builder, f: Frame, o: Opening, t: number, d0: number, d1: number, color: string, seg = 10, soffit = true) {
  const inner = archPoints(o.kind, o.w, seg), outer = archPoints(o.kind, o.w + 2 * t, seg);
  const top = o.kind === 'flat' ? t : 0;
  const I: [number, number][] = [[-o.w / 2, o.v0 - o.vs], ...inner, [o.w / 2, o.v0 - o.vs]];
  const O: [number, number][] = [[-o.w / 2 - t, o.v0 - o.vs], ...outer.map(([u, v]): [number, number] => [u, v + top]), [o.w / 2 + t, o.v0 - o.vs]];
  const P = (p: [number, number], d: number) => f.pt(o.uc + p[0], o.vs + p[1], d);
  const n = [f.nx, 0, f.nz];
  const uv = [0, 0, 0.3, 0, 0, 0.1, 0.3, 0.1];
  for (let i = 0; i < I.length - 1; i++) {
    quad(b, P(I[i], d1), P(I[i + 1], d1), P(O[i], d1), P(O[i + 1], d1), n, color, uv);
    for (const [L, s] of [[O, 1], [I, -1]] as const) {
      if (s < 0 && !soffit) continue;
      const eu = L[i + 1][0] - L[i][0], ev = L[i + 1][1] - L[i][1], el = Math.hypot(eu, ev) || 1;
      const mu = (-ev / el) * s, mv = (eu / el) * s;
      quad(b, P(L[i], d0), P(L[i + 1], d0), P(L[i], d1), P(L[i + 1], d1), [f.dx * mu, mv, f.dz * mu], shade(color, s > 0 ? 1 : 0.8), uv);
    }
  }
}

/**
 * Muro calado: `bays` arcos iguales entre u0 y u1, de v0 a v1, con espesor real (de d0 a d1). Es la pieza de los
 * soportales, los claustros, las galerías y los puentes.
 */
export function arcadeWall(
  b: Builder, f: Frame, u0: number, u1: number, v0: number, v1: number, bays: number,
  o: { pier: number; spring: number; kind?: ArchKind; d0: number; d1: number; color: string; back?: boolean; seg?: number },
) {
  const { pier, spring, kind = 'round', d0, d1, color, back = true, seg = 10 } = o;
  const bay = (u1 - u0) / bays, w = bay - pier;
  const pts = archPoints(kind, w, seg);
  const n = [f.nx, 0, f.nz], m = [-f.nx, 0, -f.nz];
  const soffit = shade(color, 0.78);
  const faces: [number, number[]][] = back ? [[d1, n], [d0, m]] : [[d1, n]];
  for (let k = 0; k < bays; k++) {
    const c = u0 + bay * (k + 0.5);
    for (const [d, nn] of faces) {
      for (const [a, z] of [[c - bay / 2, c - w / 2], [c + w / 2, c + bay / 2]]) {
        quad(b, f.pt(a, v0, d), f.pt(z, v0, d), f.pt(a, v1, d), f.pt(z, v1, d), nn, color, [a / S, v0 / S, z / S, v0 / S, a / S, v1 / S, z / S, v1 / S]);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const [pu, pv] = pts[i], [qu, qv] = pts[i + 1];
        const a = c + pu, z = c + qu;
        quad(b, f.pt(a, spring + pv, d), f.pt(z, spring + qv, d), f.pt(a, v1, d), f.pt(z, v1, d), nn, color,
          [a / S, (spring + pv) / S, z / S, (spring + qv) / S, a / S, v1 / S, z / S, v1 / S]);
      }
    }
    // jambas e intradós
    const t = (d1 - d0) / S;
    for (const s of [-1, 1]) {
      const u = c + (s * w) / 2;
      quad(b, f.pt(u, v0, d0), f.pt(u, v0, d1), f.pt(u, spring, d0), f.pt(u, spring, d1), [-f.dx * s, 0, -f.dz * s], soffit, [0, v0 / S, t, v0 / S, 0, spring / S, t, spring / S]);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [pu, pv] = pts[i], [qu, qv] = pts[i + 1];
      const el = Math.hypot(qu - pu, qv - pv) || 1;
      const nu = (qv - pv) / el, nv = -(qu - pu) / el;
      quad(b, f.pt(c + pu, spring + pv, d0), f.pt(c + qu, spring + qv, d0), f.pt(c + pu, spring + pv, d1), f.pt(c + qu, spring + qv, d1),
        [f.dx * nu, nv, f.dz * nu], soffit, [0, 0, el / S, 0, 0, t, el / S, t]);
    }
  }
}

/** Disco (reloj, medallón, rosetón) de radio r centrado en (u, v). */
export function disc(b: Builder, f: Frame, u: number, v: number, r: number, d: number, color: string, seg = 14) {
  const n = [f.nx, 0, f.nz], c = f.pt(u, v, d);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, z = ((i + 1) / seg) * Math.PI * 2;
    const p = f.pt(u + Math.cos(a) * r, v + Math.sin(a) * r, d), q = f.pt(u + Math.cos(z) * r, v + Math.sin(z) * r, d);
    quad(b, c, p, q, q, n, color, [0, 0, 0.2, 0, 0.2, 0.2, 0.2, 0.2]);
  }
}

/** Triángulo de frente con canto (frontón). */
export function gable(b: Builder, f: Frame, u0: number, u1: number, v: number, h: number, d0: number, d1: number, color: string) {
  const m = (u0 + u1) / 2, L = Math.hypot(m - u0, h) || 1;
  quad(b, f.pt(m, v + h, d1), f.pt(m, v + h, d1), f.pt(u0, v, d1), f.pt(u1, v, d1), [f.nx, 0, f.nz], color, [u0 / S, 0, u1 / S, 0, m / S, h / S, m / S, h / S]);
  for (const [a, s] of [[u0, -1], [u1, 1]]) {
    const nu = (h / L) * s, nv = (m - u0) / L;
    quad(b, f.pt(a, v, d0), f.pt(m, v + h, d0), f.pt(a, v, d1), f.pt(m, v + h, d1), [f.dx * nu, nv, f.dz * nu], color, [0, 0, 1, 0, 0, 0.2, 1, 0.2]);
  }
  quad(b, f.pt(u0, v, d0), f.pt(u1, v, d0), f.pt(u0, v, d1), f.pt(u1, v, d1), [0, -1, 0], shade(color, 0.75), [0, 0, 1, 0, 0, 0.2, 1, 0.2]);
}

/**
 * Cuerpo de revolución: perfil de [radio, altura] de abajo arriba. Con 8 lados sale una torre ochavada y con 12-16
 * columnas, cúpulas, bolas y pináculos.
 */
export function lathe(
  b: Builder, x: number, y: number, z: number, profile: readonly (readonly [number, number])[], seg: number,
  color: string | ((t: number) => string), rot = 0,
) {
  const hTop = profile[profile.length - 1][1] || 1;
  for (let k = 0; k < profile.length - 1; k++) {
    const [r0, h0] = profile[k], [r1, h1] = profile[k + 1];
    const sl = Math.hypot(r1 - r0, h1 - h0);
    if (sl < 1e-4) continue;
    const nr = (h1 - h0) / sl, ny = (r0 - r1) / sl;
    const col = typeof color === 'string' ? color : color((h0 + h1) / 2 / hTop);
    for (let i = 0; i < seg; i++) {
      const a = rot + (i / seg) * Math.PI * 2, c = rot + ((i + 1) / seg) * Math.PI * 2, m = (a + c) / 2;
      const ca = Math.cos(a), sa = Math.sin(a), cc = Math.cos(c), sc = Math.sin(c);
      const w = (Math.max(r0, r1) * (c - a)) / S;
      quad(b, [x + ca * r0, y + h0, z + sa * r0], [x + cc * r0, y + h0, z + sc * r0], [x + ca * r1, y + h1, z + sa * r1], [x + cc * r1, y + h1, z + sc * r1],
        [Math.cos(m) * nr, ny, Math.sin(m) * nr], col, [w * i, h0 / S, w * (i + 1), h0 / S, w * i, h1 / S, w * (i + 1), h1 / S]);
    }
  }
}

/** Perfil de media esfera (o de media elipse, con h distinto de r). */
export function domeProfile(r: number, h: number, bands = 6, base = 0): [number, number][] {
  return Array.from({ length: bands + 1 }, (_, i) => {
    const a = ((i / bands) * Math.PI) / 2;
    return [i === bands ? 0 : Math.cos(a) * r, base + Math.sin(a) * h];
  });
}
