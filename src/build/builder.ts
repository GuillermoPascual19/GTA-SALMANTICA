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
      // memoria a cero que el sistema no reserva hasta que se usa: sale más barato pedir de más que copiar más veces
      const next = new (this.data.constructor as new (n: number) => T)(Math.max(this.length, Math.ceil(this.data.length * 2.5), 1024));
      next.set(this.data as never);
      this.data = next;
    }
    return at;
  }
  /** Deja solo lo usado. Lo grande no se copia: tileGroup lo reparte y lo suelta enseguida. */
  trim() { return this.data = (this.length > 1e5 ? this.data.subarray(0, this.length) : this.data.slice(0, this.length)) as T; }
}
const floats = () => new Grow<Float32Array>(new Float32Array(0));
const unit8 = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127);
const unit16 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 65535);

type Ink = readonly [number, number, number];
/** Coordenadas de textura de las superficies sin dibujo. */
const NO_UV = [0.05, 0.5, 0.05, 0.5, 0.05, 0.5];
const colors = new Map<string, Ink>(), tint = new THREE.Color();
/** Color listo para la GPU. Son unos miles repetidos en millones de triángulos: leer el texto cada vez era una octava parte de la carga. */
function packed(color: string) {
  let c = colors.get(color);
  if (!c) {
    tint.set(color);
    colors.set(color, c = [unit16(tint.r), unit16(tint.g), unit16(tint.b)]);
  }
  return c;
}

/** Vértice de una superficie que se apoya en el suelo. Guarda la altura del suelo, que hace falta varias veces. */
class Drop {
  readonly ground: number;
  normal?: readonly number[];
  constructor(
    readonly x: number, readonly y: number, readonly z: number, readonly r: number, readonly g: number, readonly b: number,
    readonly u: number, readonly v: number,
  ) { this.ground = groundY(x, z); }
  static between(a: Drop, b: Drop) {
    return new Drop((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, (a.r + b.r) / 2, (a.g + b.g) / 2, (a.b + b.b) / 2, (a.u + b.u) / 2, (a.v + b.v) / 2);
  }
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
  /** No guarda nada: es de una capa que construye otro hilo. */
  mute = false;
  /** turn: giro (rad) del dibujo del suelo, para alinearlo con la plaza y no con el norte. */
  constructor(private worldUV = 0, private drape = false, private turn = 0) {}

  /** color: uno para todo el triángulo o uno por vértice. */
  tri(a: readonly number[], b: readonly number[], c: readonly number[], n: readonly number[], color: string | readonly string[], uvs?: readonly number[]) {
    if (this.mute) return;
    const [ca, cb, cc] = typeof color === 'string' ? [color, color, color] : color;
    let u: readonly number[];
    if (uvs) u = uvs;
    else if (this.worldUV) {
      const k = Math.cos(this.turn) / this.worldUV, q = Math.sin(this.turn) / this.worldUV;
      u = [a, b, c].flatMap(([x, , z]) => [x * k + z * q, x * q - z * k]);
    } else u = NO_UV;
    this.put(a, b, c, unit8(n[0]), unit8(n[1]), unit8(n[2]), packed(ca), packed(cb), packed(cc), u[0], u[1], u[2], u[3], u[4], u[5]);
  }

  /** Escribe un triángulo con la normal y los colores ya empaquetados. Se llama millones de veces: sin arrays intermedios. */
  put(
    a: readonly number[], b: readonly number[], c: readonly number[], nx: number, ny: number, nz: number, ca: Ink, cb: Ink, cc: Ink,
    ua: number, va: number, ub: number, vb: number, uc: number, vc: number,
  ) {
    if (this.drape) this.abs.push(this.absolute);
    const p = this.pos.add(9), m = this.nor.add(12), q = this.col.add(12), t = this.uv.add(6);
    const P = this.pos.data, N = this.nor.data, C = this.col.data, U = this.uv.data;
    P[p] = a[0]; P[p + 1] = a[1]; P[p + 2] = a[2];
    P[p + 3] = b[0]; P[p + 4] = b[1]; P[p + 5] = b[2];
    P[p + 6] = c[0]; P[p + 7] = c[1]; P[p + 8] = c[2];
    N[m] = N[m + 4] = N[m + 8] = nx; N[m + 1] = N[m + 5] = N[m + 9] = ny; N[m + 2] = N[m + 6] = N[m + 10] = nz;
    C[q] = ca[0]; C[q + 1] = ca[1]; C[q + 2] = ca[2];
    C[q + 4] = cb[0]; C[q + 5] = cb[1]; C[q + 6] = cb[2];
    C[q + 8] = cc[0]; C[q + 9] = cc[1]; C[q + 10] = cc[2];
    C[q + 3] = C[q + 7] = C[q + 11] = 65535;
    U[t] = ua; U[t + 1] = va; U[t + 2] = ub; U[t + 3] = vb; U[t + 4] = uc; U[t + 5] = vc;
  }

  /** Polígono horizontal (con huecos) a la altura y; `down`, visto desde abajo (techos). */
  flatPoly(poly: Poly, y: number, color: string, down = false) {
    let outer = poly.r;
    if (this.mute || outer.length < 6) return;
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
    const write = (v: Drop, y: number, nx: number, ny: number, nz: number) => {
      const p = P.add(3), m = N.add(4), c = C.add(4), u = U.add(2);
      P.data[p] = v.x; P.data[p + 1] = y; P.data[p + 2] = v.z;
      N.data[m] = nx; N.data[m + 1] = ny; N.data[m + 2] = nz;
      C.data[c] = v.r; C.data[c + 1] = v.g; C.data[c + 2] = v.b; C.data[c + 3] = 65535;
      U.data[u] = v.u; U.data[u + 1] = v.v;
    };
    const lay = (v: Drop) => {
      const n = v.normal ??= groundNormal(v.x, v.z);
      write(v, v.y + v.ground, unit8(n[0]), unit8(n[1]), unit8(n[2]));
    };
    const d2 = (a: Drop, b: Drop) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
    /** Cuánto se separa el suelo del plano que forman los tres vértices (en los puntos medios y el centro). */
    const bend = (a: Drop, b: Drop, c: Drop) => {
      const ya = a.ground, yb = b.ground, yc = c.ground;
      return Math.max(
        Math.abs(groundY((a.x + b.x) / 2, (a.z + b.z) / 2) - (ya + yb) / 2),
        Math.abs(groundY((b.x + c.x) / 2, (b.z + c.z) / 2) - (yb + yc) / 2),
        Math.abs(groundY((c.x + a.x) / 2, (c.z + a.z) / 2) - (yc + ya) / 2),
        Math.abs(groundY((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3) - (ya + yb + yc) / 3),
      );
    };
    // junto a un cortado el suelo cambia cada 2 m (cada 0,5 m al pie de un muro): ahí se trocea hasta 2 m, y más solo donde no es llano
    // (se mira también dentro del triángulo: uno grande puede tener las tres esquinas en terreno sin cortados)
    const steep = (a: Drop, b: Drop, c: Drop, i: number, j: number, k: number) => groundDetail(a.x * i + b.x * j + c.x * k, a.z * i + b.z * j + c.z * k) > 1;
    const split = (a: Drop, b: Drop, c: Drop, depth: number) => {
      if (
        Math.min(a.x, b.x, c.x) > LIMIT || Math.max(a.x, b.x, c.x) < -LIMIT ||
        Math.min(a.z, b.z, c.z) > LIMIT || Math.max(a.z, b.z, c.z) < -LIMIT
      ) return;
      const ab = d2(a, b), bc = d2(b, c), ca = d2(c, a);
      const m = Math.max(ab, bc, ca);
      const fine = m <= GUARD * GUARD && (steep(a, b, c, 1, 0, 0) || steep(a, b, c, 0, 1, 0) || steep(a, b, c, 0, 0, 1) || steep(a, b, c, 0.5, 0.5, 0) ||
        steep(a, b, c, 0, 0.5, 0.5) || steep(a, b, c, 0.5, 0, 0.5) || steep(a, b, c, 0.34, 0.33, 0.33));
      if (m <= (fine ? 0.7 : MAX * MAX) || depth > 16 || (m <= (fine ? 4 : GUARD * GUARD) && bend(a, b, c) < (fine ? TOL / 2 : TOL))) {
        lay(a); lay(b); lay(c);
        return;
      }
      // bisección por el lado más largo
      if (m === ab) { const x = Drop.between(a, b); split(a, x, c, depth + 1); split(x, b, c, depth + 1); }
      else if (m === bc) { const x = Drop.between(b, c); split(a, b, x, depth + 1); split(a, x, c, depth + 1); }
      else { const x = Drop.between(c, a); split(a, b, x, depth + 1); split(x, b, c, depth + 1); }
    };
    const { data: p } = this.pos, { data: n } = this.nor, { data: c } = this.col, { data: u } = this.uv;
    const at = (i: number) => new Drop(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], c[i * 4], c[i * 4 + 1], c[i * 4 + 2], u[i * 2], u[i * 2 + 1]);
    for (let t = 0; t < this.abs.length; t++) {
      const a = at(t * 3), b = at(t * 3 + 1), d = at(t * 3 + 2);
      if (this.abs[t]) for (const v of [a, b, d]) write(v, v.y, n[t * 12], n[t * 12 + 1], n[t * 12 + 2]);
      else split(a, b, d, 0);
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
    return g; // sin esfera: tileGroup calcula la de cada baldosa, y three.js la de lo que se quede entero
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
  const one = typeof color === 'string' ? packed(color) : null;
  const c0 = one ?? packed(color[0]), c1 = one ?? packed(color[1]), c2 = one ?? packed(color[2]), c3 = one ?? packed(color[3]);
  // con las diagonales: vale también si un lado se reduce a un punto (la punta de una cúpula)
  const ux = p3[0] - p0[0], uy = p3[1] - p0[1], uz = p3[2] - p0[2];
  const vx = p2[0] - p1[0], vy = p2[1] - p1[1], vz = p2[2] - p1[2];
  const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
  const nx = unit8(n[0]), ny = unit8(n[1]), nz = unit8(n[2]);
  const first = !same(p0, p1), second = !same(p2, p3);
  if (dot >= 0) {
    if (first) b.put(p0, p1, p2, nx, ny, nz, c0, c1, c2, uv[0], uv[1], uv[2], uv[3], uv[4], uv[5]);
    if (second) b.put(p2, p1, p3, nx, ny, nz, c2, c1, c3, uv[4], uv[5], uv[2], uv[3], uv[6], uv[7]);
  } else {
    if (first) b.put(p0, p2, p1, nx, ny, nz, c0, c2, c1, uv[0], uv[1], uv[4], uv[5], uv[2], uv[3]);
    if (second) b.put(p2, p3, p1, nx, ny, nz, c2, c3, c1, uv[4], uv[5], uv[6], uv[7], uv[2], uv[3]);
  }
}
