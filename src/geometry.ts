import type { Flat } from './types';

/**
 * Geometría 2D en planta (x, z), sin three.js ni estado: la comparten la ciudad, las físicas, los rótulos y
 * la búsqueda de puntos de aparición. Un anillo es una lista plana [x0, z0, x1, z1, ...] sin repetir el cierre.
 */

/** Área con signo de un anillo: el signo indica el sentido en que está recorrido. */
export function signedArea(r: Flat) {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}

/** El mismo anillo recorrido al revés. */
export function reverseFlat(r: Flat) {
  const out: Flat = [];
  for (let i = r.length - 2; i >= 0; i -= 2) out.push(r[i], r[i + 1]);
  return out;
}

/** Media de los vértices (no es el centro de masas, pero basta para situar un lugar). */
export function centroidOf(r: Flat): [number, number] {
  let x = 0, z = 0;
  for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; }
  return [x / (r.length / 2), z / (r.length / 2)];
}

/**
 * Simplifica un anillo (Douglas-Peucker cerrado) quitando vértices que se separan menos de
 * tol metros de la recta. Las huellas del Catastro traen muchos quiebros de centímetros: cada
 * uno partía la fachada en tramos de menos de 2,5 m, que se dibujaban ciegos (sin ventanas).
 */
export function simplifyRing(r: Flat, tol: number): Flat {
  const n = r.length / 2;
  if (n <= 4) return r;
  const keep = new Uint8Array(n);
  let far = 0, best = -1;
  for (let i = 1; i < n; i++) {
    const d = (r[i * 2] - r[0]) ** 2 + (r[i * 2 + 1] - r[1]) ** 2;
    if (d > best) { best = d; far = i; }
  }
  keep[0] = keep[far] = 1;
  const stack: [number, number][] = [[0, far], [far, n]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const a = (i % n) * 2, b = (j % n) * 2;
    const dx = r[b] - r[a], dz = r[b + 1] - r[a + 1], len = Math.hypot(dx, dz) || 1;
    let md = -1, mk = -1;
    for (let k = i + 1; k < j; k++) {
      const p = (k % n) * 2;
      const d = Math.abs((r[p] - r[a]) * dz - (r[p + 1] - r[a + 1]) * dx) / len;
      if (d > md) { md = d; mk = k; }
    }
    if (md > tol) { keep[mk % n] = 1; stack.push([i, mk], [mk, j]); }
  }
  const out: Flat = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(r[i * 2], r[i * 2 + 1]);
  return out.length >= 6 && Math.abs(signedArea(out)) > Math.abs(signedArea(r)) * 0.8 ? out : r;
}

export function pointInRing(x: number, z: number, r: Flat) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}

/** Caja que contiene un anillo o una polilínea. */
export function ringBounds(r: Flat) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
    z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]);
  }
  return { x0, z0, x1, z1 };
}

/** Segmento en planta. */
export interface Segment { ax: number; az: number; bx: number; bz: number }

/** Distancia al cuadrado de (x, z) al segmento a-b. */
export function segDist2(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  const px = ax + dx * t - x, pz = az + dz * t - z;
  return px * px + pz * pz;
}

/** Distancia de un punto al contorno de un anillo. */
export function distToRing(x: number, z: number, r: Flat) {
  let best = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = r[j], az = r[j + 1], dx = r[i] - ax, dz = r[i + 1] - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}

/** Perímetro de un anillo. */
export function ringLength(r: Flat) {
  let l = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) l += Math.hypot(r[i] - r[j], r[i + 1] - r[j + 1]);
  return l;
}

/**
 * Anillo desplazado d metros hacia donde mira la fachada (ver facing): fuera del edificio en
 * el exterior y hacia el centro del patio en los huecos. Inglete limitado en esquinas agudas.
 */
export function outsetRing(r: Flat, d: number): Flat {
  const n = r.length / 2;
  const out: Flat = [];
  for (let i = 0; i < n; i++) {
    const x = r[i * 2], z = r[i * 2 + 1];
    const p = (i + n - 1) % n, q = (i + 1) % n;
    let e1x = x - r[p * 2], e1z = z - r[p * 2 + 1], e2x = r[q * 2] - x, e2z = r[q * 2 + 1] - z;
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2;
    // normal exterior de cada lado: (dz, -dx), como en extrude
    let mx = e1z + e2z, mz = -e1x - e2x;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = e1z; mz = -e1x; } else { mx /= ml; mz /= ml; }
    const cos = Math.max(0.5, mx * e1z - mz * e1x);
    out.push(x + (mx * d) / cos, z + (mz * d) / cos);
  }
  return out;
}

/** Tramos de una polilínea que quedan fuera de todos los anillos (corta cada 50 cm). */
export function outsideOf(p: Flat, rings: Flat[]): Flat[] {
  const box = ringBounds(p);
  const near = rings.filter((r) => { const b = ringBounds(r); return b.x0 <= box.x1 && b.x1 >= box.x0 && b.z0 <= box.z1 && b.z1 >= box.z0; });
  if (!near.length) return [p];
  const free = (x: number, z: number) => !near.some((r) => pointInRing(x, z, r));
  const out: Flat[] = [];
  let run: Flat = [];
  const close = () => { if (run.length >= 4) out.push(run); run = []; };
  for (let i = 0; i < p.length - 2; i += 2) {
    const [ax, az, bx, bz] = p.slice(i, i + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    for (let k = 0; k < n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n, ex = ax + ((bx - ax) * (k + 1)) / n, ez = az + ((bz - az) * (k + 1)) / n;
      if (!free((x + ex) / 2, (z + ez) / 2)) { close(); continue; }
      if (!run.length) run.push(x, z);
      else if (k > 0) run.length -= 2; // mismo tramo recto: basta con mover el final
      run.push(ex, ez);
    }
  }
  close();
  return out;
}

/** Orienta un anillo para que sus fachadas miren a la calle (exterior) o al patio (hueco). */
export function facing(r: Flat, hole: boolean): Flat {
  return signedArea(r) > 0 !== hole ? r : reverseFlat(r);
}
