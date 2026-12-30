import * as THREE from 'three';

/**
 * Personas procedurales. El cuerpo se describe con volúmenes suaves (elipsoides y cápsulas que se funden entre sí) y
 * se convierte en malla una sola vez al cargar: así hay hombros, rodillas, manos con dedos, orejas o pliegues de la ropa
 * sin descargar ningún modelo. Lo usan el jugador (con esqueleto) y los peatones (animados en el shader).
 *
 * Medidas en metros de una persona de 1,76 m de pie, mirando a +z y con los brazos algo separados.
 */
export const HEIGHT = 1.76;
export const JOINTS = {
  hip: [0.095, 0.93, 0], knee: [0.105, 0.5, 0.012], ankle: [0.108, 0.085, -0.02],
  shoulder: [0.176, 1.428, -0.012], elbow: [0.265, 1.165, -0.02], wrist: [0.305, 0.925, 0.03],
  waist: [0, 1.04, 0], neck: [0, 1.5, -0.01],
} as const;

type V = readonly number[];
/** Distancia con signo a una superficie: negativa dentro. */
export type Field = (x: number, y: number, z: number) => number;

/** Se llama millones de veces al hacer las mallas, y Math.hypot es varias veces más lento. */
const len = (a: number, b: number, c = 0) => Math.sqrt(a * a + b * b + c * c);
const ball = (c: V, r: V): Field => (x, y, z) => {
  const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k = len(a, b, d);
  return k < 1e-6 ? -Math.min(r[0], r[1], r[2]) : (k * (k - 1)) / len(a / r[0], b / r[1], d / r[2]);
};
/** Cápsula de radio variable entre dos puntos; `flat` la aplasta en z. */
const limb = (a: V, b: V, r0: number, r1: number, flat = 1): Field => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / l2));
    return len(x - a[0] - dx * t, y - a[1] - dy * t, (z - a[2] - dz * t) / flat) - (r0 + (r1 - r0) * t);
  };
};
/** Unión con un empalme suave de radio k. */
const blend = (k: number, ...f: Field[]): Field => (x, y, z) => {
  let d = f[0](x, y, z);
  for (let i = 1; i < f.length; i++) {
    const e = f[i](x, y, z), h = Math.max(k - Math.abs(d - e), 0) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  return d;
};
const cut = (f: Field, g: Field): Field => (x, y, z) => Math.max(f(x, y, z), -g(x, y, z));
const both = (f: Field): Field => (x, y, z) => f(Math.abs(x), y, z);
const below = (h: number): Field => (_x, y) => y - h;
const above = (h: number): Field => (_x, y) => h - y;
const within = (f: Field, g: Field): Field => (x, y, z) => Math.max(f(x, y, z), g(x, y, z));

export interface Mesh { pos: number[]; nor: number[]; idx: number[] }

/** Superficie de nivel cero por «surface nets»: vértices en el centro de cada celda que cruza y normales del campo. */
export function polygonize(f: Field, lo: V, hi: V, cell: number): Mesh {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1), [nx, ny, nz] = n;
  const val = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[at(i, j, k)] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  const vert = new Int32Array(nx * ny * nz).fill(-1), out: Mesh = { pos: [], nor: [], idx: [] };
  const e = cell * 0.25;
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    let c = 0, x = 0, y = 0, z = 0;
    const edge = (a: V, b: V) => {
      const va = val[at(i + a[0], j + a[1], k + a[2])], vb = val[at(i + b[0], j + b[1], k + b[2])];
      if (va < 0 === vb < 0) return;
      const t = va / (va - vb);
      x += a[0] + (b[0] - a[0]) * t; y += a[1] + (b[1] - a[1]) * t; z += a[2] + (b[2] - a[2]) * t; c++;
    };
    for (const p of [0, 1]) for (const q of [0, 1]) { edge([0, p, q], [1, p, q]); edge([p, 0, q], [p, 1, q]); edge([p, q, 0], [p, q, 1]); }
    if (!c) continue;
    const px = lo[0] + (i + x / c) * cell, py = lo[1] + (j + y / c) * cell, pz = lo[2] + (k + z / c) * cell;
    const g = [f(px + e, py, pz) - f(px - e, py, pz), f(px, py + e, pz) - f(px, py - e, pz), f(px, py, pz + e) - f(px, py, pz - e)], l = len(g[0], g[1], g[2]) || 1;
    vert[at(i, j, k)] = out.pos.length / 3;
    out.pos.push(px, py, pz);
    out.nor.push(g[0] / l, g[1] / l, g[2] / l);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    out.idx.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]));
  };
  for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const v = val[at(i, j, k)] < 0, w = (a: number, b: number, c: number) => vert[at(i - a, j - b, k - c)];
    if (v !== val[at(i + 1, j, k)] < 0) quad(w(0, 1, 1), w(0, 0, 1), w(0, 0, 0), w(0, 1, 0), !v);
    if (v !== val[at(i, j + 1, k)] < 0) quad(w(1, 0, 1), w(1, 0, 0), w(0, 0, 0), w(0, 0, 1), !v);
    if (v !== val[at(i, j, k + 1)] < 0) quad(w(1, 1, 0), w(0, 1, 0), w(0, 0, 0), w(1, 0, 0), !v);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// El cuerpo, por prendas
// ---------------------------------------------------------------------------------------------------------
export type Garment = 'skin' | 'hair' | 'top' | 'bottom' | 'skirt' | 'shoes' | 'legs' | 'accent' | 'eye' | 'dark' | 'lip';

export interface HumanStyle {
  /** Complexión: hombros y pecho más anchos, o cintura marcada y cadera. */
  build: 'ancho' | 'fino';
  top: 'cazadora' | 'jersey' | 'abrigo';
  bottom: 'pantalon' | 'falda';
  hair: 'corto' | 'largo' | 'recogido';
  backpack?: boolean;
  scarf?: boolean;
}

export interface Part { garment: Garment; mesh: Mesh }

const J = JOINTS;

function headField(): Field {
  const skull = blend(0.05,
    ball([0, 1.665, -0.012], [0.076, 0.094, 0.093]), // cráneo
    ball([0, 1.605, 0.024], [0.057, 0.073, 0.066]), // cara
    ball([0, 1.556, 0.05], [0.03, 0.022, 0.027])); // mentón
  const nose = blend(0.012, limb([0, 1.652, 0.084], [0, 1.612, 0.107], 0.008, 0.0115), both(ball([0.01, 1.608, 0.095], [0.009, 0.007, 0.009])));
  const brow = both(ball([0.03, 1.669, 0.073], [0.027, 0.008, 0.013]));
  const cheeks = both(ball([0.042, 1.618, 0.058], [0.021, 0.019, 0.019]));
  const lips = blend(0.004, ball([0, 1.583, 0.086], [0.021, 0.0045, 0.0085]), ball([0, 1.576, 0.085], [0.017, 0.005, 0.0085]));
  const sockets = both(ball([0.031, 1.648, 0.092], [0.0165, 0.0105, 0.013]));
  const ears = both(cut(ball([0.079, 1.638, -0.008], [0.0105, 0.031, 0.0185]), ball([0.09, 1.64, -0.003], [0.007, 0.018, 0.01])));
  const neck = blend(0.03, limb([0, 1.585, -0.018], [0, 1.44, -0.028], 0.05, 0.056), both(limb([0.02, 1.47, -0.02], [0.1, 1.445, -0.025], 0.04, 0.03)));
  return blend(0.02, cut(blend(0.012, skull, nose, brow, cheeks, lips), sockets), blend(0.006, ears), neck);
}

function hairField(kind: HumanStyle['hair']): Field {
  const cap = ball([0, 1.678, -0.017], [0.088, 0.1, 0.103]);
  // la línea del pelo: despeja la frente, las sienes y las orejas
  const face = blend(0.02, ball([0, 1.6, 0.1], [0.075, 0.103, 0.1]), both(ball([0.09, 1.615, 0.022], [0.034, 0.05, 0.045])));
  const strands: Field = (x, y, z) => Math.sin(Math.atan2(x, z + 0.02) * 26 + y * 60) * 0.0016;
  const base: Field = (x, y, z) => cap(x, y, z) + strands(x, y, z);
  if (kind === 'corto') return blend(0.015, within(cut(base, face), above(1.575)), ball([0.008, 1.748, 0.03], [0.062, 0.03, 0.055]));
  const locks = both(limb([0.066, 1.69, -0.012], [0.082, 1.44, -0.03], 0.024, 0.022, 1.3));
  const back = blend(0.04, ball([0, 1.6, -0.075], [0.085, 0.13, 0.045]), ball([0, 1.47, -0.095], [0.1, 0.1, 0.035]));
  if (kind === 'largo') { const all = blend(0.03, cut(base, face), locks, back); return (x, y, z) => all(x, y, z) + strands(x, y, z); }
  return blend(0.02, cut(base, face), ball([0, 1.725, -0.115], [0.042, 0.042, 0.04]));
}

function topField(s: HumanStyle): Field {
  const w = s.build === 'ancho' ? 1 : 0.88, coat = s.top === 'abrigo', fat = coat ? 0.012 : s.top === 'cazadora' ? 0.008 : 0;
  const chest = blend(0.09,
    ball([0, 1.33, -0.005], [0.163 * w + fat, 0.15, 0.112 + fat]),
    ball([0, 1.15, 0.003], [(s.build === 'ancho' ? 0.145 : 0.12) + fat, 0.15, 0.1 + fat]),
    ball([0, 0.99, -0.004], [(s.build === 'ancho' ? 0.152 : 0.158) + fat, 0.105, 0.112 + fat]),
    both(limb([0.03, 1.46, -0.025], [0.155 * w, 1.425, -0.015], 0.045, 0.047 + fat)));
  const bust = s.build === 'fino' ? [both(ball([0.062, 1.305, 0.085], [0.058, 0.055, 0.045]))] : [both(ball([0.07, 1.35, 0.075], [0.075, 0.05, 0.035]))];
  const sh = [J.shoulder[0] * (w * 0.5 + 0.5), J.shoulder[1], J.shoulder[2]];
  const cuff = [0.301, 0.95, 0.024];
  const arm = blend(0.03,
    limb(sh, J.elbow, 0.048 + fat, 0.041 + fat), limb(J.elbow, cuff, 0.042 + fat, 0.031 + fat), ball([sh[0] + 0.008, sh[1] - 0.03, sh[2]], [0.05 + fat, 0.066, 0.055 + fat]));
  // arrugas en el codo y en la cintura
  const folds: Field = (x, y, z) => {
    const a = Math.abs(x);
    const el = Math.exp(-(((y - 1.165) / 0.05) ** 2)) * (a > 0.2 ? 1 : 0), wa = Math.exp(-(((y - 1.03) / 0.07) ** 2)) * (a < 0.2 ? 1 : 0);
    return (el * Math.sin(y * 210 + z * 60) + wa * Math.sin(y * 150 + a * 25)) * 0.0022;
  };
  const body = blend(0.035, blend(0.03, chest, ...bust), both(arm));
  const parts: Field[] = [(x, y, z) => body(x, y, z) + folds(x, y, z)];
  if (coat) {
    // faldón abierto hasta medio muslo
    parts.push((x, y, z) => {
      if (y > 1.02 || y < 0.6) return Math.max(y - 1.02, 0.6 - y, 0.01);
      const t = (1.02 - y) / 0.42, r = 1 + Math.sin(Math.atan2(x, z) * 7) * 0.012 * t;
      return (len(x / (0.17 + t * 0.055), z / (0.13 + t * 0.065)) / r - 1) * 0.13;
    });
  }
  const hem = coat ? 0.61 : s.top === 'cazadora' ? 0.935 : 0.915;
  const collar: Field = (x, y, z) => { // cuello o capucha
    const h = s.top === 'jersey' ? 0.018 : 0.034, c = 1.475 + z * -0.28;
    return len(len(x, (z + 0.022) * 0.95) - 0.062, Math.max(0, Math.abs(y - c) - h)) - (s.top === 'jersey' ? 0.009 : 0.012);
  };
  const band: Field = (x, y, z) => len(Math.max(0, len(x / 0.162, (z + 0.003) / 0.121) - 1) * 0.14, Math.max(0, Math.abs(y - 0.953) - 0.016)) - 0.007;
  const all = s.top === 'cazadora' ? blend(0.012, blend(0.03, ...parts), collar, band) : blend(0.012, blend(0.03, ...parts), collar);
  return within(all, above(hem));
}

function bottomField(s: HumanStyle, skinny = 0): Field {
  const slim = s.build === 'fino' ? -0.005 : 0;
  const leg = blend(0.045,
    limb([0.082, 0.89, -0.004], J.knee, 0.084 + slim - skinny, 0.056 + slim - skinny),
    limb(J.knee, J.ankle, 0.056 + slim - skinny, 0.043 - skinny),
    ball([0.108, 0.37, -0.028], [0.052 - skinny, 0.11, 0.054 - skinny]));
  const seat = blend(0.06, ball([0, 0.955, -0.003], [s.build === 'fino' ? 0.165 : 0.158, 0.09, 0.112]), both(ball([0.068, 0.9, -0.052], [0.078, 0.085, 0.075])));
  const folds: Field = (_x, y, z) => (Math.exp(-(((y - 0.5) / 0.05) ** 2)) * Math.sin(y * 190 + z * 40) + Math.exp(-(((y - 0.13) / 0.05) ** 2)) * Math.sin(y * 170)) * 0.0024;
  const legs = both(leg), all = blend(0.035, seat, legs);
  return within((x, y, z) => all(x, y, z) + folds(x, y, z), (x, y, z) => Math.max(below(1.0)(x, y, z), above(0.075)(x, y, z)));
}

/** Falda con vuelo; `flare` la recoge si va debajo de un abrigo. */
const skirtField = (flare: number): Field => (x, y, z) => {
  const t = Math.max(0, Math.min(1, (1.0 - y) / 0.44)), r = 1 + Math.sin(Math.atan2(x, z) * 9) * 0.03 * t;
  return Math.max((len(x / (0.145 + 0.095 * flare * t ** 0.7), z / (0.112 + 0.1 * flare * t ** 0.7)) / r - 1) * 0.15, y - 1.0, 0.56 - y);
};

const shoeField: Field = both(within(blend(0.03,
  ball([0.112, 0.045, 0.085], [0.045, 0.04, 0.085]), ball([0.11, 0.05, -0.03], [0.037, 0.05, 0.05]), limb([0.108, 0.13, -0.025], [0.109, 0.06, -0.02], 0.042, 0.042),
  ball([0.111, 0.014, 0.03], [0.048, 0.016, 0.142])), above(0.004)));

function handField(simple: boolean): Field {
  const [wx, wy, wz] = J.wrist, f: Field[] = [];
  // de lejos, los dedos juntos: sueltos son más finos que la malla y se romperían
  if (simple) return blend(0.02, limb([wx - 0.002, wy + 0.04, wz], [wx + 0.006, wy - 0.05, wz + 0.01], 0.026, 0.03, 1.2), limb([wx + 0.007, wy - 0.07, wz + 0.013], [wx, wy - 0.14, wz + 0.017], 0.027, 0.02, 1.5), limb([wx + 0.002, wy - 0.03, wz + 0.035], [wx - 0.006, wy - 0.085, wz + 0.064], 0.017, 0.014));
  const palm = blend(0.014, limb([wx - 0.002, wy + 0.04, wz - 0.004], [wx + 0.004, wy - 0.01, wz + 0.004], 0.024, 0.024, 0.95), ball([wx + 0.008, wy - 0.052, wz + 0.012], [0.017, 0.043, 0.037]));
  for (let i = 0; i < 4; i++) { // dedos algo curvados
    const z = wz + 0.042 - i * 0.0195, l = [0.062, 0.07, 0.066, 0.052][i], a = [wx + 0.012, wy - 0.085, z], m = [wx + 0.01, wy - 0.085 - l * 0.55, z + 0.003], e = [wx - 0.002, wy - 0.085 - l, z + 0.004];
    f.push(blend(0.004, limb(a, m, 0.0092, 0.0085), limb(m, e, 0.0085, 0.0072)));
  }
  const thumb = blend(0.006, limb([wx + 0.003, wy - 0.025, wz + 0.035], [wx - 0.004, wy - 0.062, wz + 0.064], 0.012, 0.01), limb([wx - 0.004, wy - 0.062, wz + 0.064], [wx - 0.008, wy - 0.09, wz + 0.068], 0.01, 0.008));
  return blend(0.007, palm, thumb, (x, y, z) => Math.min(...f.map((g) => g(x, y, z))));
}

const packField: Field = blend(0.03, ball([0, 1.26, -0.185], [0.145, 0.2, 0.075]), ball([0, 1.17, -0.235], [0.11, 0.09, 0.045]));
const strapField: Field = both((x, y, z) => {
  // correa pegada al hombro y al pecho, por fuera de la ropa
  const a = Math.atan2(y - 1.31, z + 0.01), r = len((y - 1.31) / 0.18, (z + 0.01) / 0.137);
  return a < -1.9 || (a < -0.9 && z < 0) ? 1 : len(Math.max(0, Math.abs(x - 0.098) - 0.016), (r - 1) * 0.14) - 0.006;
});
const scarfField: Field = (x, y, z) => len(len(x, z + 0.015) - 0.068, (y - 1.49 - z * 0.15) * 0.75) - 0.03 + Math.sin(Math.atan2(x, z) * 11 + y * 30) * 0.002;

/** Mallas de una persona. `detail`: tamaño de celda relativo (1 = jugador; los peatones usan mallas más gruesas). */
export function buildHuman(s: HumanStyle, detail = 1): Part[] {
  const parts: Part[] = [], fine = Math.min(detail, 6);
  const add = (garment: Garment, f: Field, lo: V, hi: V, cell: number) => parts.push({ garment, mesh: polygonize(f, lo, hi, cell) });
  add('skin', headField(), [-0.13, 1.44, -0.13], [0.13, 1.78, 0.13], 0.0058 * fine);
  add('hair', hairField(s.hair), [-0.14, 1.35, -0.18], [0.14, 1.83, 0.13], 0.0075 * fine);
  add('top', topField(s), [-0.38, s.top === 'abrigo' ? 0.58 : 0.88, -0.2], [0.38, 1.56, 0.2], 0.0125 * detail);
  const hand = handField(detail > 1.5);
  for (const k of [1, -1]) add('skin', (x, y, z) => hand(x * k, y, z), k > 0 ? [0.26, 0.74, -0.05] : [-0.36, 0.74, -0.05], k > 0 ? [0.36, 1.0, 0.14] : [-0.26, 1.0, 0.14], 0.0058 * (detail > 1.5 ? Math.min(detail * 1.2, 5) : detail));
  if (s.bottom === 'falda') {
    add('skirt', skirtField(s.top === 'abrigo' ? 0.45 : 1), [-0.3, 0.53, -0.27], [0.3, 1.03, 0.27], 0.016 * detail);
    add('legs', bottomField(s, 0.012), [-0.24, 0.05, -0.18], [0.24, 0.8, 0.18], 0.0125 * detail);
  } else add('bottom', bottomField(s), [-0.24, 0.05, -0.18], [0.24, 1.03, 0.18], 0.0125 * detail);
  for (const k of [1, -1]) add('shoes', shoeField, k > 0 ? [0.03, -0.01, -0.13] : [-0.2, -0.01, -0.13], k > 0 ? [0.2, 0.15, 0.2] : [-0.03, 0.15, 0.2], 0.009 * detail);
  if (s.backpack) {
    add('accent', packField, [-0.2, 1.0, -0.32], [0.2, 1.5, -0.08], 0.016 * detail);
    if (detail < 2) add('accent', strapField, [-0.16, 1.08, -0.2], [0.16, 1.54, 0.17], 0.009 * detail);
  }
  if (s.scarf) add('accent', scarfField, [-0.14, 1.41, -0.16], [0.14, 1.57, 0.12], 0.012 * detail);
  return parts;
}

const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Cuánto sigue un punto a cada hueso. `part` evita que la ropa del torso siga a la mano que cuelga al lado. */
export function weightsAt(x: number, y: number, z: number, part: Garment): [bone: Bone, w: number][] {
  const side = x >= 0 ? 'L' : 'R', a = Math.abs(x);
  if (part === 'skin' && a > 0.25) return [[`fore${side}`, 1]];
  if (part === 'hair' || part === 'eye' || part === 'dark' || part === 'lip') { const k = smooth(1.4, 1.52, y); return [['head', k], ['chest', 1 - k]]; }
  if (part === 'skin') { const k = smooth(1.45, 1.55, y); return [['head', k], ['chest', 1 - k]]; }
  if (part === 'accent') return [['chest', 1]];
  if (part === 'top') {
    // el brazo se separa del tronco por una línea que baja desde la axila
    const arm = smooth(-0.03, 0.045, a - (0.165 + Math.max(0, 1.36 - y) * 0.16)) * smooth(0.6, 0.9, y);
    const el = smooth(1.215, 1.115, y), spine = smooth(0.93, 1.16, y);
    const low = y < 0.9 ? smooth(0.9, 0.66, y) * 0.75 : 0, trunk = 1 - arm;
    const l = smooth(-0.13, 0.13, x), leg = trunk * (1 - spine) * low;
    return [[`fore${side}`, arm * el], [`arm${side}`, arm * (1 - el)], ['chest', trunk * spine], ['hips', trunk * (1 - spine) * (1 - low)], ['thighL', leg * l], ['thighR', leg * (1 - l)]];
  }
  if (part === 'shoes') { const k = smooth(0.14, 0.08, y); return [[`foot${side}`, k], [`shin${side}`, 1 - k]]; }
  if (part === 'skirt') { const k = smooth(0.95, 0.62, y) * 0.8, l = smooth(-0.13, 0.13, x); return [['hips', 1 - k], ['thighL', k * l], ['thighR', k * (1 - l)]]; }
  // piernas: en la entrepierna se reparten entre los dos muslos
  const thigh = smooth(1.0, 0.82, y), knee = smooth(0.55, 0.45, y), mid = part === 'bottom' && y > 0.72 ? smooth(0.05, -0.05, a) * 0.5 : 0;
  const other = side === 'L' ? 'R' : 'L';
  void z;
  return [['hips', 1 - thigh], [`thigh${side}`, thigh * (1 - knee) * (1 - mid)], [`thigh${other}`, thigh * (1 - knee) * mid], [`shin${side}`, thigh * knee]];
}

export type Bone = 'hips' | 'chest' | 'head' | `${'arm' | 'fore' | 'thigh' | 'shin' | 'foot'}${'L' | 'R'}`;
const BONES: [Bone, Bone | null, V][] = [
  ['hips', null, [0, 0.95, 0]], ['chest', 'hips', J.waist], ['head', 'chest', J.neck],
  ...(['L', 'R'] as const).flatMap((s): [Bone, Bone | null, V][] => {
    const m = (p: V) => [s === 'L' ? p[0] : -p[0], p[1], p[2]];
    return [[`arm${s}`, 'chest', m(J.shoulder)], [`fore${s}`, `arm${s}`, m(J.elbow)], [`thigh${s}`, 'hips', m(J.hip)], [`shin${s}`, `thigh${s}`, m(J.knee)], [`foot${s}`, `shin${s}`, m(J.ankle)]];
  }),
];

/** Colores y remates pintados del jugador (cremallera, costuras, cejas, labios, suela). */
function tint(g: Garment, x: number, y: number, z: number, base: THREE.Color, out: THREE.Color) {
  out.copy(base);
  const a = Math.abs(x);
  if (g === 'skin' && y > 1.5 && z > 0.05) {
    const lip = z > 0.07 ? smooth(1.25, 0.6, len(x / 0.023, (y - 1.5795) / 0.0095)) : 0;
    const brow = smooth(0.0075, 0.002, Math.abs(y - (1.6695 - Math.abs(a - 0.03) * 0.12))) * smooth(0.009, 0.016, a) * smooth(0.054, 0.044, a);
    if (lip > 0) out.lerp(new THREE.Color('#b0705f'), lip * 0.75);
    else if (brow > 0) out.lerp(new THREE.Color('#3a281d'), brow * 0.85);
    else out.lerp(new THREE.Color('#d98f73'), 0.3 * Math.max(0, 1 - len((a - 0.042) / 0.03, (y - 1.61) / 0.024)));
    if (y < 1.6 && lip === 0) out.lerp(new THREE.Color('#8d6a55'), 0.14); // sombra de barba
  } else if (g === 'top') {
    if (z > 0.03 && a < 0.0075 && y < 1.5) out.set('#b9b2a4'); // cremallera
    else if (y < 0.967 && a < 0.24) out.multiplyScalar(0.62); // elástico
    else if (a > 0.24 && y < 0.985) out.multiplyScalar(0.62);
    else if (z > 0.05 && Math.abs(y - 1.075 - (a - 0.09) * 0.7) < 0.007 && a > 0.055 && a < 0.125) out.multiplyScalar(0.5); // bolsillos
  } else if (g === 'bottom') {
    if (y > 0.965) out.multiplyScalar(0.55);
    else out.multiplyScalar(0.9 + 0.2 * Math.exp(-(((y - 0.68) / 0.13) ** 2)) * (z > 0 ? 1 : 0.4)); // vaquero gastado en el muslo
  } else if (g === 'shoes') {
    if (y < 0.026) out.set('#efece4');
    else if (z > 0.02 && a > 0.09 && a < 0.132 && y > 0.06 && Math.sin(z * 330) > 0.3) out.set('#efece4'); // cordones
  }
}

/** Ojos con iris y pupila, a juego con las cuencas de la cabeza. */
function eyes(skin: string): { geo: THREE.BufferGeometry; color: string; at: V }[] {
  // párpados: dos casquetes algo mayores que el ojo que solo dejan ver una rendija
  const lid = (theta: number, up: boolean) => { const g = new THREE.SphereGeometry(0.0129, 16, 7, 0, Math.PI * 2, 0, theta); if (!up) g.rotateX(Math.PI); return g; };
  const lids = [-1, 1].flatMap(() => [[lid(1.27, true), 0.88], [lid(1.16, false), 0.96]] as const)
    .map(([geo, f], i) => ({ geo: geo as THREE.BufferGeometry, color: `#${new THREE.Color(skin).multiplyScalar(f).getHexString()}`, at: [(i < 2 ? -1 : 1) * 0.031, 1.6485, 0.0755] }));
  return lids.concat([-1, 1].flatMap((k) => ([[0.0118, '#f2eee8', 0], [0.0062, '#4a3524', 0.0072], [0.0034, '#0c0a09', 0.0108]] as const).map(([r, color, dz]) => ({
    geo: new THREE.SphereGeometry(r, 14, 10) as THREE.BufferGeometry, color: color as string, at: [k * 0.031, 1.6485, 0.0755 + dz],
  }))));
}

export interface HumanRig { mesh: THREE.SkinnedMesh; bones: Record<Bone, THREE.Bone> }

/** Persona con esqueleto, para el jugador. */
export function rigHuman(s: HumanStyle, colors: Partial<Record<Garment, string>>): HumanRig {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], si: number[] = [], sw: number[] = [];
  const names = BONES.map((b) => b[0]), out = new THREE.Color();
  const push = (g: Garment, p: V, n: V, c: THREE.Color) => {
    pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); col.push(c.r, c.g, c.b);
    const w = weightsAt(p[0], p[1], p[2], g).filter((q) => q[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4), t = w.reduce((q, r) => q + r[1], 0);
    for (let i = 0; i < 4; i++) { si.push(w[i] ? names.indexOf(w[i][0]) : 0); sw.push(w[i] ? w[i][1] / t : 0); }
  };
  for (const { garment, mesh } of buildHuman(s)) {
    const base = new THREE.Color(colors[garment] ?? '#888888'), first = pos.length / 3;
    for (let i = 0; i < mesh.pos.length; i += 3) {
      const p = mesh.pos.slice(i, i + 3);
      tint(garment, p[0], p[1], p[2], base, out);
      push(garment, p, mesh.nor.slice(i, i + 3), out);
    }
    for (const i of mesh.idx) idx.push(first + i);
  }
  for (const { geo, color, at } of eyes(colors.skin ?? '#dda985')) {
    const first = pos.length / 3, p = geo.getAttribute('position'), n = geo.getAttribute('normal');
    out.set(color);
    for (let i = 0; i < p.count; i++) push('eye', [p.getX(i) + at[0], p.getY(i) + at[1], p.getZ(i) + at[2]], [n.getX(i), n.getY(i), n.getZ(i)], out);
    for (let i = 0; i < geo.index!.count; i++) idx.push(first + geo.index!.getX(i));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(idx);
  const bones = {} as Record<Bone, THREE.Bone>, list: THREE.Bone[] = [];
  for (const [name, parent, at] of BONES) {
    const b = new THREE.Bone(), up = BONES.find((q) => q[0] === parent)?.[2] ?? [0, 0, 0];
    b.name = name;
    b.position.set(at[0] - up[0], at[1] - up[1], at[2] - up[2]);
    if (parent) bones[parent].add(b);
    bones[name] = b;
    list.push(b);
  }
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return { mesh, bones };
}

// ---------------------------------------------------------------------------------------------------------
// Paso
// ---------------------------------------------------------------------------------------------------------
const THIGH = JOINTS.hip[1] - JOINTS.knee[1], SHIN = JOINTS.knee[1] - JOINTS.ankle[1];
/** Radianes de fase por metro recorrido (para una zancada de amplitud 1): así los pies no patinan. */
export const PHASE_PER_M = 1.86;

/** Ángulos de un paso: muslos, rodillas, brazos y codos (izquierda, derecha). El shader de los peatones hace lo mismo. */
export function gait(phase: number, amp: number) {
  const s = Math.sin(phase) * amp, c = Math.cos(phase);
  const kneeL = amp * (0.12 + 1.15 * Math.max(0, -c)), kneeR = amp * (0.12 + 1.15 * Math.max(0, c));
  const reach = (hip: number, knee: number) => THIGH * Math.cos(hip) + SHIN * Math.cos(hip + knee);
  return {
    thighL: s, thighR: -s, kneeL, kneeR, armL: -s * 0.8, armR: s * 0.8, elbow: -(0.22 + 0.9 * amp * amp + 0.2 * amp),
    /** Lo que baja la cadera para que el pie de apoyo toque el suelo. */
    drop: THIGH + SHIN - Math.max(reach(s, kneeL), reach(-s, kneeR)),
  };
}

/** Malla de un peatón: `aTag` lleva (hueco de color, extremidad, peso de la extremidad, peso de su mitad inferior). */
export function crowdGeometry(s: HumanStyle, detail: number, slots: Record<Garment, number>): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], tag: number[] = [], idx: number[] = [];
  for (const { garment, mesh } of buildHuman(s, detail)) {
    const first = pos.length / 3;
    for (let i = 0; i < mesh.pos.length; i += 3) {
      const [x, y, z] = [mesh.pos[i], mesh.pos[i + 1], mesh.pos[i + 2]], w = new Map<Bone, number>();
      for (const [b, k] of weightsAt(x, y, z, garment)) w.set(b, (w.get(b) ?? 0) + k);
      const own = x >= 0 ? 'L' : 'R', other = x >= 0 ? 'R' : 'L', q = (b: Bone) => w.get(b) ?? 0;
      const arm = q(`arm${own}`) + q(`fore${own}`), low = q(`shin${own}`) + q(`foot${own}`), leg = Math.max(0, q(`thigh${own}`) + low - q(`thigh${other}`));
      const isArm = arm > leg, total = isArm ? arm : leg;
      pos.push(x, y, z);
      nor.push(mesh.nor[i], mesh.nor[i + 1], mesh.nor[i + 2]);
      tag.push(slots[garment], total < 0.004 ? 0 : (isArm ? 3 : 1) + (own === 'L' ? 0 : 1), total, total < 0.004 ? 0 : Math.min(1, (isArm ? q(`fore${own}`) : low) / total));
    }
    for (const i of mesh.idx) idx.push(first + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aTag', new THREE.Float32BufferAttribute(tag, 4));
  g.setIndex(idx);
  return g;
}

/**
 * Versión muy sencilla de una malla de peatón: junta en uno los vértices de la misma prenda y extremidad que caen en el
 * mismo cubo de `cell` m y quita los triángulos que se quedan sin área.
 */
export function thin(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const src = Object.entries(g.attributes) as [string, THREE.BufferAttribute][], p = g.getAttribute('position'), tag = g.getAttribute('aTag');
  const ids = new Map<string, number>(), to: number[] = [], n: number[] = [], sums = src.map(() => [] as number[]);
  for (let i = 0; i < p.count; i++) {
    const key = [Math.round(p.getX(i) / cell), Math.round(p.getY(i) / cell), Math.round(p.getZ(i) / cell), tag.getX(i), tag.getY(i)].join();
    let k = ids.get(key);
    if (k === undefined) { ids.set(key, k = n.length); n.push(0); }
    to.push(k);
    n[k]++;
    src.forEach(([, a], q) => { for (let c = 0; c < a.itemSize; c++) sums[q][k * a.itemSize + c] = (sums[q][k * a.itemSize + c] ?? 0) + a.getComponent(i, c); });
  }
  const out = new THREE.BufferGeometry(), index: number[] = [], done = new Set<string>();
  src.forEach(([name, a], q) => out.setAttribute(name, new THREE.Float32BufferAttribute(sums[q].map((v, i) => v / n[Math.floor(i / a.itemSize)]), a.itemSize)));
  for (let i = 0; i < g.index!.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => to[g.index!.getX(i + k)]);
    // la misma cara, empiece por el vértice que empiece
    const key = (a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b]).join();
    if (a === b || b === c || c === a || done.has(key)) continue;
    done.add(key);
    index.push(a, b, c);
  }
  out.setIndex(index);
  return out;
}
