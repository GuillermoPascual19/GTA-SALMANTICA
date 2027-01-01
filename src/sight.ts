import * as THREE from 'three';
import { pointInRing, ringBounds } from './geometry';
import { SpatialGrid } from './spatialGrid';
import { groundY } from './terrain';
import type { Flat } from './types';

/**
 * Qué puede ver la cámara. A pie de calle casi toda la ciudad queda detrás de la primera fila de edificios, pero la GPU
 * procesaba sus vértices igual. Aquí se calcula en cada fotograma el horizonte: para cada rumbo y distancia, cuánto hay
 * que levantar la vista para pasar por encima de los edificios que están más cerca. Lo que queda entero por debajo no se
 * dibuja. Va con la cámara de ese mismo fotograma, así que nada aparece tarde al girar.
 *
 * Siempre se equivoca hacia el lado de dibujar de más: los edificios tapan un poco menos de lo que ocupan.
 */

/** Volumen macizo desde el suelo hasta `top` (m absolutos). */
export interface Block { r: Flat; holes: readonly Flat[]; top: number }

const FINE = 1; // m: rejilla con la que se rellenan las huellas
const CELL = 2; // m: rejilla que se recorre
const RAYS = 1024;
const BIN = 8, BINS = 80; // m por tramo y tramos de cada rayo
const NEAR = 12; // m: lo que está más cerca se dibuja siempre
const HIGH = 25; // m por encima del tejado más alto de su alrededor: desde ahí ya no tapa nada que compense la cuenta
const NONE = -32768;
const TURN = (2 * Math.PI) / RAYS;

export class Sight {
  /** Altura (dm) hasta la que tapa cada celda, ya metida dos metros hacia dentro del edificio. */
  private readonly grid: Int16Array;
  private readonly n: number;
  private readonly half: number;
  private readonly fine: Int16Array;
  private roof = -Infinity;
  private readonly slope = new Float32Array(RAYS * BINS);
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere();
  private readonly view = new THREE.Matrix4();
  private readonly last = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  /** Rayos calculados: desde `from`, `count` seguidos. Con 0 no se descarta nada por el horizonte. */
  private from = 0;
  private count = 0;

  private readonly near = new SpatialGrid<Block>(24);

  constructor(blocks: readonly Block[], half: number) {
    this.half = half;
    this.n = Math.ceil((half * 2) / CELL);
    this.fine = new Int16Array((this.n * (CELL / FINE)) ** 2).fill(NONE);
    this.grid = new Int16Array(this.n * this.n).fill(NONE);
    this.add(blocks);
  }

  /** Añade edificios que tapan: la ciudad llega por zonas. */
  add(blocks: readonly Block[]) {
    const { n, half, fine } = this, m = n * (CELL / FINE);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of blocks) {
      fill(fine, m, half, b);
      this.near.addRing(b.r, b);
      this.roof = Math.max(this.roof, b.top);
      const q = ringBounds(b.r);
      x0 = Math.min(x0, q.x0); z0 = Math.min(z0, q.z0); x1 = Math.max(x1, q.x1); z1 = Math.max(z1, q.z1);
    }
    // solo se rehace la parte de la rejilla que ha cambiado
    const from = (v: number) => Math.max(0, Math.floor((v + half) / CELL) - 2), to = (v: number) => Math.min(n, Math.ceil((v + half) / CELL) + 2);
    if (blocks.length) erode(fine, m, n, this.grid, from(x0), from(z0), to(x1), to(z1));
    this.last.elements.fill(0); // que la próxima cuenta no se salte por no haberse movido la cámara
  }

  /** Se llama con la cámara ya colocada, antes de decidir qué se dibuja. */
  update(camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld();
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.view.equals(this.last)) return;
    this.last.copy(this.view);
    this.frustum.setFromProjectionMatrix(this.view);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const { x, y, z } = this.eye;
    this.count = 0;
    // desde dentro de un edificio (la cámara puede atravesar un muro) sus paredes no se ven y no tapan nada
    if (y > this.roof + HIGH || this.near.near(x, z)?.some((b) => y < b.top && pointInRing(x, z, b.r))) return;
    this.aim(camera);
    for (let k = 0; k < this.count; k++) this.march((this.from + k) % RAYS);
  }

  /** Rumbos que caben en la pantalla. */
  private aim(camera: THREE.PerspectiveCamera) {
    const ahead = camera.getWorldDirection(this.v), mid = Math.atan2(ahead.x, ahead.z);
    let side = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const d = this.v.set(sx, sy, 0.5).unproject(camera).sub(this.eye).normalize();
      // mirando casi en vertical caben todos los rumbos
      if (Math.abs(d.y) > 0.97) side = Math.PI;
      side = Math.max(side, Math.abs(wrap(Math.atan2(d.x, d.z) - mid)));
    }
    if (side > 2) { this.from = 0; this.count = RAYS; return; }
    this.from = mod(Math.floor((mid - side) / TURN) - 1);
    this.count = Math.min(RAYS, Math.ceil((2 * side) / TURN) + 4);
  }

  private march(ray: number) {
    const { grid, n, half, slope, roof } = this, { x, y, z } = this.eye, a = ray * TURN;
    // en celdas; `| 0` redondea hacia cero, así que lo negativo se descarta antes
    const dx = Math.sin(a) / CELL, dz = Math.cos(a) / CELL, x0 = (x + half) / CELL, z0 = (z + half) / CELL;
    let max = -Infinity;
    for (let b = 0, at = ray * BINS; b < BINS; b++) {
      const step = b < 25 ? CELL : CELL * 2, end = (b + 1) * BIN;
      for (let d = b * BIN + step / 2; d < end; d += step) {
        const i = x0 + dx * d, j = z0 + dz * d;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const h = grid[(j | 0) * n + (i | 0)];
        if (h === NONE) continue;
        const s = (h / 10 - y) / d;
        if (s > max) max = s;
      }
      slope[at + b] = max;
      // ni el tejado más alto de la ciudad asomaría ya desde más lejos
      if (max * end > roof - y && max > 0) { slope.fill(max, at + b + 1, at + BINS); return; }
    }
  }

  /** ¿Asoma por encima del horizonte algo de `top` m de alto que ocupa los rumbos `mid` ± `side`, entre `d0` y `d1` m? */
  private above(mid: number, side: number, d0: number, d1: number, top: number) {
    const bin = Math.min(BINS, Math.floor(d0 / BIN)) - 1;
    if (bin < 0) return true;
    // si está más alto que la cámara, lo que más asoma es su parte más cercana; si está más bajo, la más lejana
    const rise = top - this.eye.y, need = rise / (rise > 0 ? d0 : d1);
    let seen = false;
    for (let k = Math.floor((mid - side) / TURN), end = Math.ceil((mid + side) / TURN); k <= end; k++) {
      const ray = mod(k);
      if (mod(ray - this.from) >= this.count) continue; // fuera de la pantalla
      if (this.slope[ray * BINS + bin] < need) return true;
      seen = true;
    }
    return !seen; // entero fuera de los rayos calculados: no se sabe
  }

  /** Distancia (m) de la cámara a un punto del suelo, contando lo alta que está. */
  away(x: number, z: number) { return Math.hypot(x - this.eye.x, z - this.eye.z, Math.max(0, this.eye.y - groundY(x, z))); }

  /** ¿Puede verse algo de lo que hay dentro de la caja? Mira pantalla (más ajustado que three.js, que usa esferas) y horizonte. */
  box(b: THREE.Box3) {
    if (!this.frustum.intersectsBox(b)) return false;
    if (!this.count) return true;
    const { x, z } = this.eye, nx = Math.max(b.min.x - x, x - b.max.x, 0), nz = Math.max(b.min.z - z, z - b.max.z, 0), d0 = Math.hypot(nx, nz);
    if (d0 < NEAR) return true;
    const mid = Math.atan2((b.min.x + b.max.x) / 2 - x, (b.min.z + b.max.z) / 2 - z);
    let side = 0, d1 = 0;
    for (const px of [b.min.x, b.max.x]) for (const pz of [b.min.z, b.max.z]) {
      side = Math.max(side, Math.abs(wrap(Math.atan2(px - x, pz - z) - mid)));
      d1 = Math.max(d1, Math.hypot(px - x, pz - z));
    }
    return this.above(mid, side, d0, d1, b.max.y);
  }

  /** ¿Puede verse algo de `tall` m de alto apoyado en (x, y, z)? `r`: radio, contando su sombra. Mira pantalla y horizonte. */
  spot(x: number, y: number, z: number, tall: number, r: number) {
    this.ball.center.set(x, y + tall / 2, z);
    this.ball.radius = r + tall / 2;
    if (!this.frustum.intersectsSphere(this.ball)) return false;
    if (!this.count) return true;
    const dx = x - this.eye.x, dz = z - this.eye.z, d = Math.hypot(dx, dz);
    if (d < NEAR + r) return true;
    return this.above(Math.atan2(dx, dz), Math.asin(r / d), d - r, d + r, y + tall);
  }
}

const mod = (k: number) => ((k % RAYS) + RAYS) % RAYS;
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Rellena por filas la huella (sin sus patios) con la altura del edificio, si es más alto que lo que ya había. */
export function fill(out: Int16Array, m: number, half: number, b: Block) {
  const { x0, z0, x1, z1 } = ringBounds(b.r), top = Math.max(NONE + 1, Math.min(32767, Math.floor(b.top * 10)));
  if (x1 < -half || z1 < -half || x0 > half || z0 > half) return;
  const cuts: number[] = [];
  for (let j = Math.max(0, Math.floor((z0 + half) / FINE)); j < Math.min(m, Math.ceil((z1 + half) / FINE)); j++) {
    const z = (j + 0.5) * FINE - half;
    cuts.length = 0;
    for (const r of [b.r, ...b.holes]) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
      if (r[i + 1] > z !== r[k + 1] > z) cuts.push(r[i] + ((z - r[i + 1]) * (r[k] - r[i])) / (r[k + 1] - r[i + 1]));
    }
    cuts.sort((p, q) => p - q);
    for (let c = 0; c + 1 < cuts.length; c += 2) {
      const end = Math.min(m, Math.ceil((cuts[c + 1] + half) / FINE - 0.5));
      for (let i = Math.max(0, Math.ceil((cuts[c] + half) / FINE - 0.5)); i < end; i++) if (out[j * m + i] < top) out[j * m + i] = top;
    }
  }
}

/** De la rejilla fina a la que se recorre: cada celda tapa lo que el más bajo de sus alrededores, a dos metros a la redonda. */
function erode(fine: Int16Array, m: number, n: number, out: Int16Array, x0: number, z0: number, x1: number, z1: number) {
  const k = CELL / FINE, rows = new Int16Array(n * m);
  const least = (at: (i: number) => number, c: number) => {
    let low = 32767;
    for (let i = (c - 1) * k; i < (c + 2) * k; i++) low = Math.min(low, i < 0 || i >= m ? NONE : at(i));
    return low;
  };
  for (let j = Math.max(0, (z0 - 1) * k); j < Math.min(m, (z1 + 1) * k); j++) for (let c = x0; c < x1; c++) rows[j * n + c] = least((i) => fine[j * m + i], c);
  for (let c = z0; c < z1; c++) for (let i = x0; i < x1; i++) out[c * n + i] = least((j) => rows[j * n + i], c);
}
