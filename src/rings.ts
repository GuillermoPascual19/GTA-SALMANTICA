import type { Flat } from './types';

export function signedArea(r: Flat) {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}

export function reverseFlat(r: Flat) {
  const out: Flat = [];
  for (let i = r.length - 2; i >= 0; i -= 2) out.push(r[i], r[i + 1]);
  return out;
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

/** Orienta un anillo para que sus fachadas miren a la calle (exterior) o al patio (hueco). */
export function facing(r: Flat, hole: boolean): Flat {
  return signedArea(r) > 0 !== hole ? r : reverseFlat(r);
}
