import * as THREE from 'three';
import { reverseFlat, signedArea } from '../geometry';
import { groundDetail, groundNormal, groundY, hasTerrain } from '../terrain';
import type { Flat, Poly } from '../types';

/** Mitad del lado del suelo base: lo que queda fuera no se ve y no se construye. */
let drapeLimit = Infinity;
export const setDrapeLimit = (m: number) => { drapeLimit = m; };

/** Hash estable para variar colores sin aleatoriedad entre recargas. */
export function hash(n: number) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967295;
}
export const pick = <T,>(arr: readonly T[], seed: number) => arr[Math.floor(hash(seed) * arr.length) % arr.length];

const toV2 = (r: Flat) => {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < r.length; i += 2) out.push(new THREE.Vector2(r[i], r[i + 1]));
  return out;
};
type Packed = Float32Array | Int8Array | Uint16Array;
/** Array con tipo que crece solo. La ciudad son millones de vértices: en arrays normales ocupaba más de un giga. */
export class Grow<T extends Packed> {
  length = 0;
  constructor(public data: T) {}
  /** Hace sitio para `n` valores más y devuelve dónde empiezan. */
  add(n: number) {
    const at = this.length;
    this.length += n;
    if (this.length > this.data.length) {
      const next = new (this.data.constructor as new (n: number) => T)(Math.max(this.length, Math.ceil(this.data.length * 1.6), 1024));
      next.set(this.data as never);
      this.data = next;
    }
    return at;
  }
  /** Recorta lo que sobra y suelta la memoria de más. */
  trim() { this.data = this.data.slice(0, this.length) as T; return this.data; }
}
const floats = () => new Grow<Float32Array>(new Float32Array(0));
const unit8 = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127);
const unit16 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 65535);

const colors = new Map<string, readonly [number, number, number]>(), tint = new THREE.Color();
/** Color listo para la GPU. Son unos miles repetidos en millones de triángulos: leer el texto cada vez era una octava parte de la carga. */
function packed(color: string) {
  let c = colors.get(color);
  if (!c) {
    tint.set(color);
    colors.set(color, c = [unit16(tint.r), unit16(tint.g), unit16(tint.b)]);
  }
  return c;
}

/**
 * Acumula triángulos en arrays planos y compactos (normales en 8 bits y colores en 16). Si worldUV > 0, las superficies horizontales
 * reciben UV en coordenadas de mundo (1 repetición = worldUV metros).
 * Con drape, al construir se trocean los triángulos grandes y se apoyan sobre el relieve
 * (la y de cada vértice pasa a ser altura sobre el suelo); los triángulos emitidos con
 * absolute = true (tableros de puente) mantienen su y tal cual.
 */
export class Builder {
  pos = floats();
  /** Cuatro valores por vértice (el último solo rellena, para que la GPU lea alineado). */
  nor = new Grow<Int8Array>(new Int8Array(0));
  col = new Grow<Uint16Array>(new Uint16Array(0));
  uv = floats();
  abs: boolean[] = [];
  /** Mientras sea true, los triángulos nuevos no se apoyan sobre el relieve. */
  absolute = false;
  /** turn: giro (rad) del dibujo del suelo, para alinearlo con la plaza y no con el norte. */
  constructor(private worldUV = 0, private drape = false, private turn = 0) {}

  /** color: uno para todo el triángulo o uno por vértice. */
  tri(a: number[], b: number[], c: number[], n: number[], color: string | readonly string[], uvs?: number[]) {
    this.abs.push(this.absolute);
    const p = this.pos.add(9), m = this.nor.add(12), q0 = this.col.add(12), t = this.uv.add(6);
    const P = this.pos.data, N = this.nor.data, C = this.col.data, U = this.uv.data, nx = unit8(n[0]), ny = unit8(n[1]), nz = unit8(n[2]);
    for (let k = 0; k < 3; k++) {
      P[p + k] = a[k]; P[p + 3 + k] = b[k]; P[p + 6 + k] = c[k];
      N[m + k * 4] = nx; N[m + k * 4 + 1] = ny; N[m + k * 4 + 2] = nz;
    }
    for (let i = 0; i < 3; i++) {
      const c = packed(typeof color === 'string' ? color : color[i]);
      C[q0 + i * 4] = c[0]; C[q0 + i * 4 + 1] = c[1]; C[q0 + i * 4 + 2] = c[2]; C[q0 + i * 4 + 3] = 65535;
    }
    if (uvs) for (let k = 0; k < 6; k++) U[t + k] = uvs[k];
    else if (this.worldUV) {
      const k = Math.cos(this.turn) / this.worldUV, q = Math.sin(this.turn) / this.worldUV;
      [a, b, c].forEach(([x, , z], i) => { U[t + i * 2] = x * k + z * q; U[t + i * 2 + 1] = x * q - z * k; });
    } else for (let k = 0; k < 6; k++) U[t + k] = k % 2 ? 0.5 : 0.05;
  }

  /** Polígono horizontal (con huecos) a la altura y; `down`, visto desde abajo (techos). */
  flatPoly(poly: Poly, y: number, color: string, down = false) {
    let outer = poly.r;
    if (outer.length < 6) return;
    if (signedArea(outer) < 0) outer = reverseFlat(outer);
    const holes = poly.holes.map((h) => (signedArea(h) > 0 ? reverseFlat(h) : h));
    const contour = toV2(outer);
    const holePts = holes.map(toV2);
    const faces = THREE.ShapeUtils.triangulateShape(contour, holePts);
    const all = contour.concat(...holePts);
    for (const [a, b, c] of faces) {
      const [p, q, s] = [a, c, b].map((k) => [all[k].x, y, all[k].y]);
      if (down) this.tri(p, s, q, [0, -1, 0], color);
      else this.tri(p, q, s, [0, 1, 0], color);
    }
  }

  get empty() { return this.pos.length === 0; }

  /**
   * Trocea los triángulos y los apoya sobre el suelo. Solo se trocea donde hace falta: un lado
   * se parte si mide más de MAX m y el relieve se separa más de TOL m del plano del triángulo
   * (en llano o en una cuesta uniforme basta un triángulo grande). Lo que cae fuera del suelo
   * base (el río sigue kilómetros más allá) se descarta.
   */
  private applyDrape() {
    const MAX = 5, GUARD = 24, TOL = 0.008, LIMIT = drapeLimit;
    const P = floats(), N = new Grow<Int8Array>(new Int8Array(0)), C = new Grow<Uint16Array>(new Uint16Array(0)), U = floats();
    type V = { p: number[]; c: number[]; u: number[] };
    const mid = (a: V, b: V): V => ({
      p: a.p.map((v, k) => (v + b.p[k]) / 2), c: a.c.map((v, k) => (v + b.c[k]) / 2), u: a.u.map((v, k) => (v + b.u[k]) / 2),
    });
    const d2 = (a: V, b: V) => (a.p[0] - b.p[0]) ** 2 + (a.p[2] - b.p[2]) ** 2;
    const emit = (vs: V[], n: number[] | null) => {
      for (const v of vs) {
        const p = P.add(3), m = N.add(4), c = C.add(4), u = U.add(2), w = n ?? groundNormal(v.p[0], v.p[2]);
        P.data[p] = v.p[0]; P.data[p + 1] = v.p[1] + (n ? 0 : groundY(v.p[0], v.p[2])); P.data[p + 2] = v.p[2];
        for (let k = 0; k < 3; k++) { N.data[m + k] = unit8(w[k]); C.data[c + k] = v.c[k]; }
        C.data[c + 3] = 65535;
        U.data[u] = v.u[0]; U.data[u + 1] = v.u[1];
      }
    };
    /** Cuánto se separa el suelo del plano que forman los tres vértices (en los puntos medios y el centro). */
    const bend = (a: V, b: V, c: V) => {
      const ya = groundY(a.p[0], a.p[2]), yb = groundY(b.p[0], b.p[2]), yc = groundY(c.p[0], c.p[2]);
      const at = (x: number, z: number, y: number) => Math.abs(groundY(x, z) - y);
      return Math.max(
        at((a.p[0] + b.p[0]) / 2, (a.p[2] + b.p[2]) / 2, (ya + yb) / 2),
        at((b.p[0] + c.p[0]) / 2, (b.p[2] + c.p[2]) / 2, (yb + yc) / 2),
        at((c.p[0] + a.p[0]) / 2, (c.p[2] + a.p[2]) / 2, (yc + ya) / 2),
        at((a.p[0] + b.p[0] + c.p[0]) / 3, (a.p[2] + b.p[2] + c.p[2]) / 3, (ya + yb + yc) / 3),
      );
    };
    const split = (a: V, b: V, c: V, depth: number) => {
      if (
        Math.min(a.p[0], b.p[0], c.p[0]) > LIMIT || Math.max(a.p[0], b.p[0], c.p[0]) < -LIMIT ||
        Math.min(a.p[2], b.p[2], c.p[2]) > LIMIT || Math.max(a.p[2], b.p[2], c.p[2]) < -LIMIT
      ) return;
      const ab = d2(a, b), bc = d2(b, c), ca = d2(c, a);
      const m = Math.max(ab, bc, ca);
      // junto a un cortado el suelo cambia cada 2 m (cada 0,5 m al pie de un muro): ahí se trocea hasta 2 m, y más solo donde no es llano
      // (se mira también dentro del triángulo: uno grande puede tener las tres esquinas en terreno sin cortados)
      const fine = m <= GUARD * GUARD && [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.34, 0.33, 0.33]]
        .some(([i, j, k]) => groundDetail(a.p[0] * i + b.p[0] * j + c.p[0] * k, a.p[2] * i + b.p[2] * j + c.p[2] * k) > 1);
      if (m <= (fine ? 0.7 : MAX * MAX) || depth > 16 || (m <= (fine ? 4 : GUARD * GUARD) && bend(a, b, c) < (fine ? TOL / 2 : TOL))) return emit([a, b, c], null);
      // bisección por el lado más largo
      if (m === ab) { const x = mid(a, b); split(a, x, c, depth + 1); split(x, b, c, depth + 1); }
      else if (m === bc) { const x = mid(b, c); split(a, b, x, depth + 1); split(a, x, c, depth + 1); }
      else { const x = mid(c, a); split(a, b, x, depth + 1); split(x, b, c, depth + 1); }
    };
    for (let t = 0; t < this.abs.length; t++) {
      const vs: V[] = [0, 1, 2].map((k) => {
        const i = t * 3 + k;
        const { data: p } = this.pos, { data: c } = this.col, { data: u } = this.uv;
        return { p: [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], c: [c[i * 4], c[i * 4 + 1], c[i * 4 + 2]], u: [u[i * 2], u[i * 2 + 1]] };
      });
      if (this.abs[t]) emit(vs, [0, 1, 2].map((k) => this.nor.data[t * 12 + k] / 127));
      else split(vs[0], vs[1], vs[2], 0);
    }
    this.pos = P; this.nor = N; this.col = C; this.uv = U;
  }

  build() {
    if (this.drape && hasTerrain()) this.applyDrape();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.trim(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.trim(), 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.trim(), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.trim(), 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** Aclara (k > 1) u oscurece (k < 1) un color. */
export function shade(color: string, k: number) {
  const c = new THREE.Color(color);
  c.r = Math.min(1, c.r * k); c.g = Math.min(1, c.g * k); c.b = Math.min(1, c.b * k);
  return '#' + c.getHexString();
}

const same = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-5;

/**
 * Cuadrilátero con la cara hacia n, sea cual sea el orden de los vértices.
 * color: uno para todo o uno por vértice (p0..p3).
 */
export function quad(b: Builder, p0: number[], p1: number[], p2: number[], p3: number[], n: number[], color: string | readonly string[], uv: number[]) {
  const c = typeof color === 'string' ? [color, color, color, color] : color;
  // con las diagonales: vale también si un lado se reduce a un punto (la punta de una cúpula)
  const ux = p3[0] - p0[0], uy = p3[1] - p0[1], uz = p3[2] - p0[2];
  const vx = p2[0] - p1[0], vy = p2[1] - p1[1], vz = p2[2] - p1[2];
  const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
  const [u0, w0, u1, w1, u2, w2, u3, w3] = uv;
  const first = !same(p0, p1), second = !same(p2, p3);
  if (dot >= 0) {
    if (first) b.tri(p0, p1, p2, n, [c[0], c[1], c[2]], [u0, w0, u1, w1, u2, w2]);
    if (second) b.tri(p2, p1, p3, n, [c[2], c[1], c[3]], [u2, w2, u1, w1, u3, w3]);
  } else {
    if (first) b.tri(p0, p2, p1, n, [c[0], c[2], c[1]], [u0, w0, u2, w2, u1, w1]);
    if (second) b.tri(p2, p3, p1, n, [c[2], c[3], c[1]], [u2, w2, u3, w3, u1, w1]);
  }
}
