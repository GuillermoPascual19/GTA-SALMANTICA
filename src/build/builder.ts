import * as THREE from 'three';
import { reverseFlat, signedArea } from '../geometry';
import { groundNormal, groundY, hasTerrain } from '../terrain';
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
/**
 * Acumula triángulos en arrays planos. Si worldUV > 0, las superficies horizontales
 * reciben UV en coordenadas de mundo (1 repetición = worldUV metros).
 * Con drape, al construir se trocean los triángulos grandes y se apoyan sobre el relieve
 * (la y de cada vértice pasa a ser altura sobre el suelo); los triángulos emitidos con
 * absolute = true (tableros de puente) mantienen su y tal cual.
 */
export class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  abs: boolean[] = [];
  /** Mientras sea true, los triángulos nuevos no se apoyan sobre el relieve. */
  absolute = false;
  private c = new THREE.Color();
  /** turn: giro (rad) del dibujo del suelo, para alinearlo con la plaza y no con el norte. */
  constructor(private worldUV = 0, private drape = false, private turn = 0) {}

  /** color: uno para todo el triángulo o uno por vértice. */
  tri(a: number[], b: number[], c: number[], n: number[], color: string | readonly string[], uvs?: number[]) {
    this.abs.push(this.absolute);
    this.pos.push(...a, ...b, ...c);
    this.nor.push(...n, ...n, ...n);
    for (let i = 0; i < 3; i++) {
      if (i === 0 || typeof color !== 'string') this.c.set(typeof color === 'string' ? color : color[i]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    if (uvs) this.uv.push(...uvs);
    else if (this.worldUV) {
      const k = Math.cos(this.turn) / this.worldUV, q = Math.sin(this.turn) / this.worldUV;
      for (const [x, , z] of [a, b, c]) this.uv.push(x * k + z * q, x * q - z * k);
    } else this.uv.push(0.05, 0.5, 0.05, 0.5, 0.05, 0.5);
  }

  /** Polígono horizontal (con huecos) a la altura y. */
  flatPoly(poly: Poly, y: number, color: string) {
    let outer = poly.r;
    if (outer.length < 6) return;
    if (signedArea(outer) < 0) outer = reverseFlat(outer);
    const holes = poly.holes.map((h) => (signedArea(h) > 0 ? reverseFlat(h) : h));
    const contour = toV2(outer);
    const holePts = holes.map(toV2);
    const faces = THREE.ShapeUtils.triangulateShape(contour, holePts);
    const all = contour.concat(...holePts);
    for (const [a, b, c] of faces) {
      this.tri([all[a].x, y, all[a].y], [all[c].x, y, all[c].y], [all[b].x, y, all[b].y], [0, 1, 0], color);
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
    const P: number[] = [], N: number[] = [], C: number[] = [], U: number[] = [];
    type V = { p: number[]; c: number[]; u: number[] };
    const mid = (a: V, b: V): V => ({
      p: a.p.map((v, k) => (v + b.p[k]) / 2), c: a.c.map((v, k) => (v + b.c[k]) / 2), u: a.u.map((v, k) => (v + b.u[k]) / 2),
    });
    const d2 = (a: V, b: V) => (a.p[0] - b.p[0]) ** 2 + (a.p[2] - b.p[2]) ** 2;
    const emit = (vs: V[], n: number[] | null) => {
      for (const v of vs) {
        if (n) {
          P.push(v.p[0], v.p[1], v.p[2]);
          N.push(...n);
        } else {
          P.push(v.p[0], v.p[1] + groundY(v.p[0], v.p[2]), v.p[2]);
          N.push(...groundNormal(v.p[0], v.p[2]));
        }
        C.push(...v.c);
        U.push(...v.u);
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
      if (m <= MAX * MAX || depth > 12 || (m <= GUARD * GUARD && bend(a, b, c) < TOL)) return emit([a, b, c], null);
      // bisección por el lado más largo
      if (m === ab) { const x = mid(a, b); split(a, x, c, depth + 1); split(x, b, c, depth + 1); }
      else if (m === bc) { const x = mid(b, c); split(a, b, x, depth + 1); split(a, x, c, depth + 1); }
      else { const x = mid(c, a); split(a, b, x, depth + 1); split(x, b, c, depth + 1); }
    };
    for (let t = 0; t < this.abs.length; t++) {
      const vs: V[] = [0, 1, 2].map((k) => {
        const i = t * 3 + k;
        return { p: this.pos.slice(i * 3, i * 3 + 3), c: this.col.slice(i * 3, i * 3 + 3), u: this.uv.slice(i * 2, i * 2 + 2) };
      });
      if (this.abs[t]) emit(vs, this.nor.slice(t * 9, t * 9 + 3));
      else split(vs[0], vs[1], vs[2], 0);
    }
    this.pos = P; this.nor = N; this.col = C; this.uv = U;
  }

  build() {
    if (this.drape && hasTerrain()) this.applyDrape();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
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
