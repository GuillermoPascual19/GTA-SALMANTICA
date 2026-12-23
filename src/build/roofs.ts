import * as THREE from 'three';
import { centroidOf, outsetRing, pointInRing, reverseFlat, ringLength, signedArea } from '../geometry';
import type { Flat } from '../types';
import { Builder, quad, shade } from './builder';

/** Rectángulo mínimo que envuelve una huella: centro, eje largo (ux, uz) y semilados. */
export function orientedBox(r: Flat) {
  let best = { cx: 0, cz: 0, ux: 1, uz: 0, hl: 0, hw: 0 }, area = Infinity;
  const n = r.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    let ux = r[j * 2] - r[i * 2], uz = r[j * 2 + 1] - r[i * 2 + 1];
    const l = Math.hypot(ux, uz);
    if (l < 0.3) continue;
    ux /= l; uz /= l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const a = r[k * 2] * ux + r[k * 2 + 1] * uz, b = -r[k * 2] * uz + r[k * 2 + 1] * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const s = (a1 - a0) * (b1 - b0);
    if (s >= area - 1e-6) continue;
    area = s;
    const am = (a0 + a1) / 2, bm = (b0 + b1) / 2, long = a1 - a0 >= b1 - b0;
    best = {
      cx: am * ux - bm * uz, cz: am * uz + bm * ux,
      ux: long ? ux : -uz, uz: long ? uz : ux,
      hl: Math.max(a1 - a0, b1 - b0) / 2, hw: Math.min(a1 - a0, b1 - b0) / 2,
    };
  }
  return best;
}

type P3 = [number, number, number];

/**
 * Cubierta definida por una altura h(t), con t de -1 a 1 a lo ancho de la huella (dos aguas, bóveda, un agua). Se
 * triangula la huella, se corta por las líneas `cuts` y se levanta cada vértice; los hastiales salen de prolongar
 * cada muro hasta el perfil. Vale para cualquier contorno, no solo rectángulos.
 */
function profileRoof(
  b: Builder, wall: Builder, ring: Flat, holes: Flat[], y: number, color: string, wallColor: string,
  cuts: number[], height: (t: number) => number, across: boolean,
) {
  const bx = orientedBox(ring);
  // t mide a través de la cumbrera
  const [px, pz, half] = across ? [bx.ux, bx.uz, bx.hl] : [-bx.uz, bx.ux, bx.hw];
  const tOf = (x: number, z: number) => ((x - bx.cx) * px + (z - bx.cz) * pz) / (half || 1);
  const hOf = (x: number, z: number) => height(Math.max(-1, Math.min(1, tOf(x, z))));
  const v2 = (r: Flat) => Array.from({ length: r.length / 2 }, (_, i) => new THREE.Vector2(r[i * 2], r[i * 2 + 1]));
  const outer = v2(signedArea(ring) < 0 ? reverseFlat(ring) : ring);
  const inner = holes.map((h) => v2(signedArea(h) > 0 ? reverseFlat(h) : h));
  const all = outer.concat(...inner);
  let polys: [number, number][][] = THREE.ShapeUtils.triangulateShape(outer, inner).map((f) => f.map((i) => [all[i].x, all[i].y]));
  for (const c of cuts) {
    polys = polys.flatMap((p) => [clip(p, (x, z) => tOf(x, z) - c), clip(p, (x, z) => c - tOf(x, z))]).filter((p) => p.length >= 3);
  }
  for (const p of polys) {
    const q = p.map(([x, z]): P3 => [x, y + hOf(x, z), z]);
    const n = normalUp(q);
    if (!n) continue;
    for (let i = 1; i < q.length - 1; i++) {
      // la teja baja con la pendiente: u a lo largo de la cumbrera, v por el faldón
      const uv = [q[0], q[i], q[i + 1]].flatMap((s) => [(-s[0] * pz + s[2] * px) / 2, Math.hypot((s[0] * px + s[2] * pz), 0) / 2 / Math.max(0.3, n[1])]);
      const T: [P3, P3, P3] = [q[0], q[i], q[i + 1]];
      const cr = (T[1][2] - T[0][2]) * (T[2][0] - T[0][0]) - (T[1][0] - T[0][0]) * (T[2][2] - T[0][2]);
      if (cr >= 0) b.tri(T[0], T[1], T[2], n, color, uv);
      else b.tri(T[0], T[2], T[1], n, color, [uv[0], uv[1], uv[4], uv[5], uv[2], uv[3]]);
    }
  }
  // hastiales
  for (const r of [ring, ...holes]) {
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = r[i * 2], az = r[i * 2 + 1], cx = r[j * 2], cz = r[j * 2 + 1];
      const len = Math.hypot(cx - ax, cz - az);
      if (len < 0.05) continue;
      const ta = tOf(ax, az), tc = tOf(cx, cz);
      const stops = [0, ...cuts.map((c) => (c - ta) / (tc - ta || 1e-9)).filter((s) => s > 0.001 && s < 0.999).sort((p, q) => p - q), 1];
      const nrm = [(cz - az) / len, 0, -(cx - ax) / len];
      for (let k = 0; k < stops.length - 1; k++) {
        const s0 = stops[k], s1 = stops[k + 1];
        const x0 = ax + (cx - ax) * s0, z0 = az + (cz - az) * s0, x1 = ax + (cx - ax) * s1, z1 = az + (cz - az) * s1;
        const h0 = hOf(x0, z0), h1 = hOf(x1, z1);
        if (h0 < 0.02 && h1 < 0.02) continue;
        const u0 = (len * s0) / 3, u1 = (len * s1) / 3;
        quad(wall, [x0, y, z0], [x1, y, z1], [x0, y + h0, z0], [x1, y + h1, z1], nrm, wallColor, [u0, y / 3, u1, y / 3, u0, (y + h0) / 3, u1, (y + h1) / 3]);
      }
    }
  }
}

/** Recorta un polígono convexo por el semiplano f >= 0. */
function clip(p: [number, number][], f: (x: number, z: number) => number) {
  const out: [number, number][] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const fa = f(a[0], a[1]), fb = f(b[0], b[1]);
    if (fa >= 0) out.push(a);
    if (fa * fb < -1e-12) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

function normalUp(q: P3[]): P3 | null {
  for (let i = 1; i < q.length - 1; i++) {
    const [a, b, c] = [q[0], q[i], q[i + 1]];
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) continue;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    return [nx / l, ny / l, nz / l];
  }
  return null;
}

/** Cubierta radial (pirámide, cúpula, bulbo): la huella se encoge hacia su centro según el perfil. */
function radialRoof(b: Builder, ring: Flat, y: number, color: string, levels: [number, number][]) {
  const [cx, cz] = centroidOf(ring);
  const n = ring.length / 2;
  const at = (i: number, [k, h]: [number, number]): P3 => [cx + (ring[i * 2] - cx) * k, y + h, cz + (ring[i * 2 + 1] - cz) * k];
  let v = 0;
  for (let s = 0; s < levels.length - 1; s++) {
    const [k0, h0] = levels[s], [k1, h1] = levels[s + 1];
    let step = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p0 = at(i, levels[s]), p1 = at(j, levels[s]), p2 = at(i, levels[s + 1]), p3 = at(j, levels[s + 1]);
      const ex = ring[j * 2] - ring[i * 2], ez = ring[j * 2 + 1] - ring[i * 2 + 1], len = Math.hypot(ex, ez);
      if (len < 0.02) continue;
      const mx = ez / len, mz = -ex / len;
      const apothem = Math.abs((ring[i * 2] - cx) * mx + (ring[i * 2 + 1] - cz) * mz);
      const run = (k0 - k1) * apothem, rise = h1 - h0, sl = Math.hypot(run, rise) || 1;
      step = Math.max(step, sl);
      quad(b, p0, p1, p2, p3, [(mx * rise) / sl, run / sl, (mz * rise) / sl], color, [0, v, (len * k0) / 2, v, 0, v + sl / 2, (len * k1) / 2, v + sl / 2]);
    }
    v += step / 2;
  }
}

/**
 * Cubierta de "Simple 3D Buildings" (roof:shape) sobre un cuerpo que termina en y, con rise metros de alto. Devuelve
 * false si la forma no se conoce o no sube nada: quien llama decide qué poner.
 */
export function shapedRoof(
  b: Builder, wall: Builder, shape: string | undefined, ring: Flat, holes: Flat[], y: number, rise: number,
  color: string, wallColor: string, across = false,
): boolean {
  if (!shape || shape === 'flat' || !(rise > 0.05)) return false;
  const profile = (cuts: number[], h: (t: number) => number) => profileRoof(b, wall, ring, holes, y, color, wallColor, cuts, h, across);
  switch (shape) {
    case 'gabled': case 'saltbox': profile([0], (t) => rise * (1 - Math.abs(t))); return true;
    case 'gambrel': profile([-0.6, 0, 0.6], (t) => rise * (Math.abs(t) > 0.6 ? (1 - Math.abs(t)) * 1.5 : 1 - Math.abs(t) * 0.667)); return true;
    case 'skillion': profile([], (t) => (rise * (1 + t)) / 2); return true;
    case 'round': profile([-0.92, -0.7, -0.38, 0, 0.38, 0.7, 0.92], (t) => rise * Math.sqrt(Math.max(0, 1 - t * t))); return true;
    case 'pyramidal': case 'cone': radialRoof(b, ring, y, color, [[1, 0], [0, rise]]); return true;
    case 'dome': radialRoof(b, ring, y, color, Array.from({ length: 7 }, (_, i): [number, number] => {
      const a = ((i / 6) * Math.PI) / 2;
      return [i === 6 ? 0 : Math.cos(a), Math.sin(a) * rise];
    })); return true;
    case 'onion': radialRoof(b, ring, y, color, [[1, 0], [1.18, rise * 0.15], [1.2, rise * 0.3], [0.95, rise * 0.5], [0.5, rise * 0.68], [0.18, rise * 0.82], [0, rise]]); return true;
    case 'hipped': case 'half-hipped': case 'mansard':
      return hipRoof(b, ring, holes, y, color, 14, rise, Infinity) || (profile([0], (t) => rise * (1 - Math.abs(t))), true);
    default: return false;
  }
}

/**
 * Tejado de teja a cuatro aguas sobre cualquier huella: los faldones suben desde el alero
 * (el anillo de la cornisa) hasta el anillo metido d metros hacia dentro, y lo que queda en
 * medio se cierra plano a la altura de la cumbrera (en los bloques grandes, como un tejado
 * con azotea o patio). Pendiente ~22°, la habitual de la teja árabe. Si el anillo metido se
 * cruza consigo mismo (huellas estrechas o muy quebradas), prueba con la mitad y, si tampoco,
 * devuelve false para que el tejado quede plano.
 */
export function hipRoof(b: Builder, ring: Flat, holes: Flat[], y: number, color: string, maxD = 5, maxRise = Infinity, slope0 = maxD > 5 ? 0.55 : 0.4) {
  let area = Math.abs(signedArea(ring)), per = ringLength(ring);
  for (const h of holes) { area -= Math.abs(signedArea(h)); per += ringLength(h); }
  if (area < 12 || per <= 0) return false;
  let d = Math.min(maxD, (0.85 * area) / per);
  if (d < 0.8) return false;
  const all = [ring, ...holes];
  let inset = all.map((r) => outsetRing(r, -d));
  if (!insetOk(ring, holes, inset)) {
    d *= 0.5;
    inset = all.map((r) => outsetRing(r, -d));
    if (d < 0.8 || !insetOk(ring, holes, inset)) return false;
  }
  const rise = Math.min(maxRise, d * slope0);
  const slope = Math.hypot(d, rise);
  const dark = shade(color, 0.93);
  all.forEach((r, k) => {
    const ins = inset[k];
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = r[i * 2], az = r[i * 2 + 1], bx = r[j * 2], bz = r[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      const nl = Math.hypot(rise, d);
      const nrm = [(nx * rise) / nl, d / nl, (nz * rise) / nl];
      const ul = len / 2, vl = slope / 2;
      quad(b, [ax, y, az], [bx, y, bz], [ins[i * 2], y + rise, ins[i * 2 + 1]], [ins[j * 2], y + rise, ins[j * 2 + 1]], nrm,
        [dark, dark, color, color], [0, 0, ul, 0, 0, vl, ul, vl]);
    }
  });
  b.flatPoly({ r: inset[0], holes: inset.slice(1) }, y + rise, color);
  return true;
}

/**
 * ¿Es válido el juego de anillos metidos? Ningún lado se da la vuelta (cruce consigo mismo),
 * el anillo exterior queda dentro de la huella y fuera de los patios, y los de los patios
 * quedan fuera de su patio y dentro de la huella.
 */
function insetOk(ring: Flat, holes: Flat[], inset: Flat[]) {
  const all = [ring, ...holes];
  for (let k = 0; k < all.length; k++) {
    const r = all[k], s = inset[k];
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ex = r[j * 2] - r[i * 2], ez = r[j * 2 + 1] - r[i * 2 + 1];
      const fx = s[j * 2] - s[i * 2], fz = s[j * 2 + 1] - s[i * 2 + 1];
      if (ex * fx + ez * fz <= 0 && ex * ex + ez * ez > 0.01) return false;
      const x = s[i * 2], z = s[i * 2 + 1];
      if (!pointInRing(x, z, ring)) return false;
      if (holes.some((h) => pointInRing(x, z, h))) return false;
    }
  }
  return true;
}
