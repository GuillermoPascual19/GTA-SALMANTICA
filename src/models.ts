import * as THREE from 'three';
import { lit } from './light';

/**
 * Vehículos procedurales con las medidas y la silueta de los que más se ven en España. Los nombres son inventados y no
 * llevan marcas ni logotipos: lo que los hace reconocibles son las proporciones.
 *
 * Cada carrocería es una superficie continua (secciones a lo largo del coche) con el habitáculo encima. Un atributo
 * por vértice dice si es chapa (se tiñe con el color del coche y brilla), cristal (brilla) o lo demás.
 */
export type CarModel = 'utilitario' | 'compacto' | 'todocamino' | 'furgoneta' | 'taxi' | 'seiscientos' | 'reparto' | 'policia' | 'autobus';

export interface CarSpec {
  name: string;
  /** Largo, ancho, alto y batalla (m). */
  L: number; W: number; H: number; wb: number;
  /** Radio de rueda, altura del bajo y voladizo delantero. */
  wheel: number; sill: number; front: number;
  /** Morro, base del parabrisas y cintura: alturas. */
  nose: number; cowl: number; belt: number;
  /** De delante hacia atrás desde el morro: base del parabrisas, techo (inicio y fin) y base de la luneta. */
  ws: number; r0: number; r1: number; rg: number;
  /** Altura de la tapa del maletero (igual que la cintura en los que no lo tienen aparte). */
  deck: number;
  /** Cortes de las ventanillas a lo largo del lateral (fracciones de 0 a 1): entre cada dos hay un cristal. */
  windows: [number, number][];
  tail: 'alto' | 'ancho' | 'redondo';
  /** Reparto entre el tráfico y entre los aparcados. */
  share: number; parked: number;
  colors: readonly string[];
  /** Aceleración y velocidad punta relativas al utilitario. */
  pep: number; top: number;
}

const COMMON = ['#f4f4f1', '#f4f4f1', '#e9e9e6', '#8f959a', '#b9bdc0', '#4c5156', '#1c1d20', '#1c1d20', '#a3231f', '#1f3a68', '#2f5d8c', '#6b2024'];
const FLEET = ['#f6f6f4'];

export const CARS: Record<CarModel, CarSpec> = {
  utilitario: {
    name: 'Íbero 1.2', L: 4.06, W: 1.78, H: 1.45, wb: 2.56, wheel: 0.31, sill: 0.2, front: 0.8, nose: 0.68, cowl: 0.96, belt: 0.95,
    ws: 0.98, r0: 1.78, r1: 3.35, rg: 3.86, deck: 0.98, windows: [[0.05, 0.42], [0.46, 0.76], [0.79, 0.88]], tail: 'ancho', share: 0.27, parked: 0.33, colors: COMMON, pep: 1, top: 1,
  },
  compacto: {
    name: 'Leonés FR', L: 4.37, W: 1.8, H: 1.45, wb: 2.69, wheel: 0.33, sill: 0.18, front: 0.86, nose: 0.66, cowl: 0.95, belt: 0.94,
    ws: 1.14, r0: 2.0, r1: 3.55, rg: 4.14, deck: 0.98, windows: [[0.05, 0.41], [0.45, 0.76], [0.79, 0.9]], tail: 'ancho', share: 0.2, parked: 0.22, colors: [...COMMON, '#c8102e'], pep: 1.15, top: 1.15,
  },
  todocamino: {
    name: 'Cascái', L: 4.43, W: 1.84, H: 1.63, wb: 2.67, wheel: 0.36, sill: 0.26, front: 0.88, nose: 0.84, cowl: 1.1, belt: 1.09,
    ws: 1.1, r0: 1.9, r1: 3.6, rg: 4.2, deck: 1.12, windows: [[0.05, 0.4], [0.44, 0.74], [0.77, 0.9]], tail: 'alto', share: 0.23, parked: 0.24, colors: COMMON, pep: 0.95, top: 1.05,
  },
  furgoneta: {
    name: 'Berlinga', L: 4.4, W: 1.85, H: 1.82, wb: 2.79, wheel: 0.33, sill: 0.22, front: 0.86, nose: 0.86, cowl: 1.13, belt: 1.08,
    ws: 0.92, r0: 1.62, r1: 4.12, rg: 4.36, deck: 1.1, windows: [[0.05, 0.35], [0.39, 0.66], [0.7, 0.93]], tail: 'alto', share: 0.1, parked: 0.12, colors: ['#f4f4f1', '#f4f4f1', '#8f959a', '#35506e', '#7a2a28', '#c9cbc6'], pep: 0.8, top: 0.9,
  },
  taxi: {
    name: 'Taxi', L: 4.69, W: 1.81, H: 1.47, wb: 2.69, wheel: 0.33, sill: 0.17, front: 0.92, nose: 0.68, cowl: 0.96, belt: 0.95,
    ws: 1.25, r0: 2.05, r1: 3.4, rg: 4.05, deck: 1.02, windows: [[0.05, 0.42], [0.46, 0.8]], tail: 'ancho', share: 0.08, parked: 0, colors: FLEET, pep: 1, top: 1.05,
  },
  seiscientos: {
    name: 'Pelotilla 600', L: 3.3, W: 1.38, H: 1.4, wb: 2.0, wheel: 0.27, sill: 0.2, front: 0.55, nose: 0.6, cowl: 0.88, belt: 0.86,
    ws: 0.86, r0: 1.3, r1: 2.25, rg: 2.72, deck: 0.8, windows: [[0.05, 0.5], [0.55, 0.9]], tail: 'redondo', share: 0.02, parked: 0.02, colors: ['#e9e2cc', '#a9c4c9', '#b5402f', '#d8d3c4', '#5f7f6a'], pep: 0.55, top: 0.7,
  },
  reparto: {
    name: 'Furgón de reparto', L: 5.5, W: 2.05, H: 2.5, wb: 3.3, wheel: 0.35, sill: 0.26, front: 0.98, nose: 0.98, cowl: 1.32, belt: 1.28,
    ws: 0.82, r0: 1.5, r1: 5.36, rg: 5.47, deck: 1.3, windows: [[0.04, 0.24]], tail: 'alto', share: 0.06, parked: 0, colors: ['#f6f6f4', '#f6f6f4', '#e0b11e', '#f6f6f4'], pep: 0.65, top: 0.85,
  },
  policia: {
    name: 'Policía Local', L: 4.43, W: 1.84, H: 1.63, wb: 2.67, wheel: 0.36, sill: 0.26, front: 0.88, nose: 0.84, cowl: 1.1, belt: 1.09,
    ws: 1.1, r0: 1.9, r1: 3.6, rg: 4.2, deck: 1.12, windows: [[0.05, 0.4], [0.44, 0.74], [0.77, 0.9]], tail: 'alto', share: 0.02, parked: 0, colors: FLEET, pep: 1.25, top: 1.25,
  },
  autobus: {
    name: 'Autobús urbano', L: 12, W: 2.55, H: 3.1, wb: 5.9, wheel: 0.48, sill: 0.3, front: 2.7, nose: 1.1, cowl: 1.15, belt: 1.15,
    ws: 0.1, r0: 0.3, r1: 11.85, rg: 11.95, deck: 1.15, windows: [], tail: 'alto', share: 0.02, parked: 0, colors: ['#b3262b'], pep: 0.5, top: 0.75,
  },
};
export const CAR_MODELS = Object.keys(CARS) as CarModel[];

/** Modelo al azar según el reparto del tráfico o de los aparcados (`r` en [0, 1)). */
export function pickCar(r: number, use: 'share' | 'parked' = 'share'): CarModel {
  const total = CAR_MODELS.reduce((s, m) => s + CARS[m][use], 0);
  let k = r * total;
  return CAR_MODELS.find((m) => (k -= CARS[m][use]) < 0) ?? 'utilitario';
}

/** Frontal: faros, luz diurna, parrilla y paragolpes. Alturas en m; anchos, en fracciones del semiancho del morro. */
interface Face {
  /** Alto del faro y dónde empieza hacia el centro. */
  lamp: number; inner: number;
  /** Dibujo de la luz: dos focos, ele, línea sobre el faro, tres trazos o dos focos y línea debajo. */
  light: 'focos' | 'ele' | 'linea' | 'trazos' | 'cejas';
  /** Parrilla: cuánto baja del borde del faro (arriba y abajo), semiancho arriba y abajo, y su relleno. */
  grille: { y0: number; y1: number; top: number; bottom: number; fill: 'lamas' | 'malla' | 'barras' | 'lisa'; frame?: boolean };
  /** Entrada de aire inferior (alto y semiancho), antinieblas y paragolpes de plástico sin pintar. */
  intake: [number, number]; fog?: boolean; raw?: boolean;
}
const FACES: Record<Exclude<CarModel, 'seiscientos'>, Face> = {
  utilitario: { lamp: 0.13, inner: 0.56, light: 'ele', grille: { y0: 0.02, y1: 0.12, top: 0.5, bottom: 0.4, fill: 'malla', frame: true }, intake: [0.1, 0.62], fog: true },
  compacto: { lamp: 0.1, inner: 0.5, light: 'trazos', grille: { y0: 0.01, y1: 0.15, top: 0.44, bottom: 0.27, fill: 'malla', frame: true }, intake: [0.13, 0.82] },
  todocamino: { lamp: 0.12, inner: 0.62, light: 'linea', grille: { y0: 0, y1: 0.24, top: 0.58, bottom: 0.46, fill: 'barras', frame: true }, intake: [0.12, 0.7], fog: true, raw: true },
  furgoneta: { lamp: 0.2, inner: 0.66, light: 'cejas', grille: { y0: 0.1, y1: 0.17, top: 0.6, bottom: 0.56, fill: 'lisa' }, intake: [0.15, 0.6], fog: true, raw: true },
  taxi: { lamp: 0.12, inner: 0.54, light: 'focos', grille: { y0: 0, y1: 0.13, top: 0.48, bottom: 0.4, fill: 'lamas', frame: true }, intake: [0.09, 0.7], fog: true },
  policia: { lamp: 0.12, inner: 0.62, light: 'linea', grille: { y0: 0, y1: 0.24, top: 0.58, bottom: 0.46, fill: 'barras', frame: true }, intake: [0.12, 0.7], fog: true, raw: true },
  reparto: { lamp: 0.27, inner: 0.68, light: 'focos', grille: { y0: 0.06, y1: 0.27, top: 0.6, bottom: 0.6, fill: 'lamas' }, intake: [0.12, 0.7], raw: true },
  autobus: { lamp: 0.2, inner: 0.6, light: 'focos', grille: { y0: 0.03, y1: 0.1, top: 0.4, bottom: 0.4, fill: 'lisa' }, intake: [0.12, 0.78], fog: true },
};

const PAINT = 1, GLASS = 2, MATTE = 0;
const DARK = '#191a1c', TRIM = '#26282a', PANE = '#1c242b', CHROME = '#c3c7ca';
type P3 = [number, number, number];

/** Malla en construcción: posiciones, normales, color y acabado por vértice. */
class Shell {
  pos: number[] = []; nor: number[] = []; col: number[] = []; fin: number[] = [];
  private c = new THREE.Color();

  tri(a: P3, b: P3, c: P3, color: string, finish: number, n?: [P3, P3, P3]) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f: P3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...f);
    if (l < 1e-9) return;
    this.pos.push(...a, ...b, ...c);
    if (n) this.nor.push(...n[0], ...n[1], ...n[2]);
    else for (let i = 0; i < 3; i++) this.nor.push(f[0] / l, f[1] / l, f[2] / l);
    this.c.set(color);
    for (let i = 0; i < 3; i++) { this.col.push(this.c.r, this.c.g, this.c.b); this.fin.push(finish); }
  }
  /** Cuadrilátero a-b-c-d en orden; `out` es un punto interior del que la cara debe mirar hacia fuera. */
  quad(a: P3, b: P3, c: P3, d: P3, color: string, finish = MATTE, out: P3 = [0, 0.7, 0]) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [(a[0] + c[0]) / 2 - out[0], (a[1] + c[1]) / 2 - out[1], (a[2] + c[2]) / 2 - out[2]];
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) [b, d] = [d, b];
    this.tri(a, b, c, color, finish);
    this.tri(a, c, d, color, finish);
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string, finish = MATTE) {
    const c: P3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    for (const x of [x0, x1]) this.quad([x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1], color, finish, c);
    for (const y of [y0, y1]) this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color, finish, c);
    for (const z of [z0, z1]) this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], color, finish, c);
  }
  /** Superficie reglada entre secciones con normales suaves. `paint(i, j)` da color y acabado de cada celda. */
  loft(rows: P3[][], paint: (i: number, j: number) => [string, number], inside: (i: number) => P3) {
    const N: P3[][] = rows.map((r) => r.map(() => [0, 0, 0]));
    const faces: [number, number][][] = [];
    for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++) {
      const q: [number, number][] = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
      const [a, b, c, d] = q.map(([k, l]) => rows[k][l]);
      const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      const n: P3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const o = inside(i), out = n[0] * (a[0] - o[0]) + n[1] * (a[1] - o[1]) + n[2] * (a[2] - o[2]) >= 0 ? 1 : -1;
      if (out < 0) q.reverse();
      for (const [k, l] of q) for (let t = 0; t < 3; t++) N[k][l][t] += n[t] * out;
      faces.push(q);
    }
    for (const r of N) for (const n of r) { const l = Math.hypot(...n) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
    for (const q of faces) {
      const i = Math.min(...q.map((c) => c[0])), j = Math.min(...q.map((c) => c[1]));
      const [color, finish] = paint(i, j), v = q.map(([k, l]) => rows[k][l]), n = q.map(([k, l]) => N[k][l]);
      this.tri(v[0], v[1], v[2], color, finish, [n[0], n[1], n[2]]);
      this.tri(v[0], v[2], v[3], color, finish, [n[0], n[2], n[3]]);
    }
  }
  /** Suaviza las juntas de la chapa: los vértices que coinciden comparten normal si sus caras casi siguen la misma curva. */
  private weld() {
    const at = new Map<string, number[]>(), { pos, nor, fin } = this;
    for (let i = 0; i < fin.length; i++) {
      if (fin[i] !== PAINT) continue;
      const k = [0, 1, 2].map((t) => Math.round(pos[i * 3 + t] * 500)).join();
      const l = at.get(k);
      if (l) l.push(i); else at.set(k, [i]);
    }
    const old = nor.slice(), dot = (i: number, j: number) => old[i * 3] * old[j * 3] + old[i * 3 + 1] * old[j * 3 + 1] + old[i * 3 + 2] * old[j * 3 + 2];
    for (const l of at.values()) for (const i of l) {
      const n = [0, 0, 0];
      for (const j of l) if (dot(i, j) > 0.6) for (let t = 0; t < 3; t++) n[t] += old[j * 3 + t];
      const len = Math.hypot(...n) || 1;
      for (let t = 0; t < 3; t++) nor[i * 3 + t] = n[t] / len;
    }
  }
  build() {
    this.weld();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aFinish', new THREE.Float32BufferAttribute(this.fin, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** Rueda con neumático, llanta y radios, centrada en el origen y con el eje a lo largo de x. */
export function wheelShell(s: Shell, x: number, z: number, r: number, side: number, seg = 16) {
  const w = r * 0.62, xo = x, xi = x - side * w, rim = r * 0.68, at = (q: number, a: number, k: number): P3 => [q, r + Math.sin(a) * k, z + Math.cos(a) * k];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2, c: P3 = [(xo + xi) / 2, r, z];
    s.quad(at(xo, a, r), at(xo, b, r), at(xi, b, r), at(xi, a, r), '#141414', MATTE, c);
    s.quad(at(xo, a, r), at(xo, b, r), at(xo, b, rim), at(xo, a, rim), '#1a1a1a', MATTE, c);
    const spoke = i % 3 !== 2;
    s.quad(at(xo - side * 0.012, a, rim), at(xo - side * 0.012, b, rim), [xo - side * 0.004, r, z], [xo - side * 0.004, r, z], spoke ? '#a9adb1' : '#2a2c2e', MATTE, c);
  }
}

function buildCar(m: CarModel, wheels: boolean): THREE.BufferGeometry {
  const c = CARS[m], s = new Shell(), zf = c.L / 2, hw = c.W / 2;
  const fromNose = (d: number) => zf - d;
  const axle = [fromNose(c.front), fromNose(c.front + c.wb)];
  const bus = m === 'autobus';
  const round = m === 'seiscientos' ? 0.34 : bus ? 0.05 : 0.17;
  /** Semiancho de la carrocería a `d` m del morro: se cierra en los extremos. */
  const half = (d: number) => {
    const f = Math.max(0, 1 - d / 0.75), b = Math.max(0, 1 - (c.L - d) / 0.6);
    return hw * (1 - round * (bus ? 0.4 : 1) * f ** 2.4 - round * 0.75 * b ** 2.4);
  };
  /** Altura de la carrocería (capó, cintura, maletero). */
  const top = (d: number) => {
    if (d < c.ws) return lerp(c.nose, c.cowl, Math.sin((Math.min(1, d / c.ws) * Math.PI) / 2) ** 0.8);
    if (d > c.rg) return lerp(c.deck, c.deck - (m === 'seiscientos' ? 0.22 : 0.04), smooth((d - c.rg) / (c.L - c.rg)));
    return lerp(c.belt, c.deck, smooth((d - c.r1) / (c.rg - c.r1)));
  };

  // ---- carrocería ----
  const ds = [0, 0.012, 0.04, 0.09, 0.22, 0.42, 0.7, c.ws, c.ws + 0.25, lerp(c.ws, c.rg, 0.35), lerp(c.ws, c.rg, 0.65), c.r1, c.rg, c.L - 0.32, c.L - 0.09, c.L - 0.04, c.L - 0.012, c.L]
    .sort((a, b) => a - b).filter((d, i, l) => i === 0 || d - l[i - 1] > 0.01);
  /** Canto redondeado de los extremos: de 1 en la punta a 0 a 9 cm, en cuarto de círculo. */
  const edge = (d: number) => { const t = Math.max(0, 1 - d / 0.09); return 1 - Math.sqrt(1 - t * t); };
  const rows = ds.map((d) => {
    const z = fromNose(d), end = edge(Math.min(d, c.L - d)), h = top(d) - end * 0.07, w = half(d) - end * 0.06, y0 = c.sill + end * 0.05;
    const side: [number, number][] = [[w - 0.08, y0], [w - 0.02, y0 + 0.1], [w, lerp(y0, h, 0.45)], [w - 0.005, lerp(y0, h, 0.72)], [w - 0.02, h - 0.07], [w - 0.055, h - 0.02], [w - 0.12, h], [w * 0.5, h + 0.015], [0, h + 0.02]];
    return [...side.map(([x, y]): P3 => [x, y, z]), ...side.slice(0, -1).reverse().map(([x, y]): P3 => [-x, y, z])];
  });
  const last = rows[0].length - 2;
  s.loft(rows, (_i, j) => (j === 0 || j === last ? [TRIM, MATTE] : ['#ffffff', PAINT]), (i) => [0, 0.5, fromNose(ds[i])]);
  for (const row of [rows[0], rows[rows.length - 1]]) { // frontal y trasera
    const z = row[0][2], n = row.length;
    for (let j = 0; j < (n - 1) / 2; j++) s.quad(row[j], row[j + 1], row[n - 2 - j], row[n - 1 - j], j === 0 ? TRIM : '#ffffff', j === 0 ? MATTE : PAINT, [0, 0.6, z * 0.5]);
  }

  // ---- habitáculo: base en la cintura, techo más estrecho ----
  const tumble = bus ? 0.02 : m === 'reparto' ? 0.1 : m === 'furgoneta' ? 0.13 : 0.2;
  const wb = hw - (bus ? 0.01 : 0.075), wt = hw - tumble, yr = c.H - 0.035;
  /** Lateral: `u` de delante a atrás y `v` de la cintura al techo; `o` lo separa hacia fuera. */
  const flank = (side: number, u: number, v: number, o = 0): P3 => {
    const d0 = lerp(c.ws, c.rg, u), d1 = lerp(c.r0, c.r1, u), bulge = Math.sin(v * Math.PI) * 0.02;
    // el canto del techo es curvo
    const k = Math.max(0, (v - 0.88) / 0.12), curl = (bus ? 0.05 : 0.09) * (1 - Math.sqrt(1 - k * k));
    return [side * (lerp(Math.min(wb, half(d0) - 0.04), wt, v) + bulge - curl + o), lerp(top(d0) - 0.02, yr, v), fromNose(lerp(d0, d1, v))];
  };
  const U = [0, 0.04, 0.2, 0.4, 0.6, 0.8, 0.96, 1], V = [0, 0.33, 0.66, 0.88, 0.95, 0.985, 1];
  for (const side of [-1, 1]) {
    s.loft(U.map((u) => V.map((v) => flank(side, u, v))), () => ['#ffffff', PAINT], () => [0, c.belt, 0]);
    const panes = bus ? Array.from({ length: 7 }, (_, i): [number, number] => [0.015 + i * 0.139, 0.142 + i * 0.139]) : c.windows;
    for (const [a, b] of panes) {
      const v0 = bus ? 0.02 : 0.07, v1 = bus ? 0.78 : 0.87;
      s.loft([a, (a + b) / 2, b].map((u) => [v0, (v0 + v1) / 2, v1].map((v) => flank(side, u, v, 0.008))), () => [PANE, GLASS], () => [0, c.belt, 0]);
    }
  }
  // parabrisas y luneta
  for (const u of [0, 1]) {
    const bow = (u ? -1 : 1) * (bus ? 0.06 : 0.09);
    const at = (k: number, v: number, o: number): P3 => {
      const l = flank(1, u, v), arch = (1 - (2 * k - 1) ** 2) * bow * (1 - v * 0.6);
      return [lerp(-l[0], l[0], k), l[1] + o * 0.6, l[2] + arch + (u ? -o : o)];
    };
    const K = [0, 0.05, 0.27, 0.5, 0.73, 0.95, 1], G = [0.05, 0.27, 0.5, 0.73, 0.95];
    s.loft(K.map((k) => V.map((v) => at(k, v, 0))), () => ['#ffffff', PAINT], () => [0, c.belt, 0]);
    if (!(m === 'reparto' && u === 1)) s.loft(G.map((k) => [u ? 0.12 : 0.03, 0.33, 0.66, u ? 0.86 : 0.93].map((v) => at(k, v, 0.008))), () => [PANE, GLASS], () => [0, c.belt, 0]);
  }
  // techo abombado
  const roofRows = [0, 0.06, 0.35, 0.65, 0.94, 1].map((u) => {
    const a = flank(1, u, 1), lift = Math.sin(Math.min(1, Math.min(u, 1 - u) * 8) * (Math.PI / 2)) * 0.035;
    return [1, 0.86, 0.45, 0, -0.45, -0.86, -1].map((k): P3 => [a[0] * k, a[1] + (Math.abs(k) === 1 ? 0 : lift * (Math.abs(k) > 0.8 ? 0.75 : 1)), a[2] + (1 - k * k) * (u === 0 ? 1 : u === 1 ? -1 : 0) * (bus ? 0.024 : 0.036)]);
  });
  s.loft(roofRows, () => ['#ffffff', PAINT], () => [0, c.belt, 0]);

  // ---- luces, parrilla, matrículas ----
  const cap = half(0.03) - 0.06, zn = zf + 0.006, zt = -zf - 0.006, nose = top(0) - 0.07;
  const front = (x0: number, x1: number, y0: number, y1: number, color: string, f = MATTE, dz = 0) => s.quad([x0, y0, zn + dz], [x1, y0, zn + dz], [x1, y1, zn + dz], [x0, y1, zn + dz], color, f);
  const rear = (x0: number, x1: number, y0: number, y1: number, color: string, f = MATTE, dz = 0) => s.quad([-x0, y0, zt - dz], [-x1, y0, zt - dz], [-x1, y1, zt - dz], [-x0, y1, zt - dz], color, f);
  const plate = (at: typeof front, y: number) => {
    at(-0.26, 0.26, y, y + 0.115, '#f3f3ef', MATTE, 0.006);
    at(-0.26, -0.215, y, y + 0.115, '#1f4fa3', MATTE, 0.008);
    for (let i = 0; i < 7; i++) if (i !== 4) at(-0.18 + i * 0.056, -0.145 + i * 0.056, y + 0.025, y + 0.09, '#1b1b1b', MATTE, 0.008);
  };
  /** Faro o piloto que dobla la esquina: parte en el frente y parte en el costado. */
  const lamp = (d0: number, d1: number, y0: number, y1: number, inner: number, color: string) => {
    for (const side of [-1, 1]) {
      const back = d0 > c.L / 2, at = back ? rear : front, D = [0.01, 0.05, 0.12, 0.24, d1].filter((d) => d <= d1);
      at(side * inner, side * cap, y0, y1, color, GLASS, 0.002);
      const x = (d: number) => side * (half(back ? c.L - d : d) + 0.004 - edge(d) * 0.06);
      const z = (d: number) => (back ? -zf + d : zf - d);
      for (let i = 0; i + 1 < D.length; i++) {
        const t = D[i] / d1, t1 = D[i + 1] / d1, up = (k: number) => lerp(y0, y1, 0.35 * k);
        s.quad([x(D[i]), up(t), z(D[i])], [x(D[i + 1]), up(t1), z(D[i + 1])], [x(D[i + 1]), y1, z(D[i + 1])], [x(D[i]), y1, z(D[i])], color, GLASS);
      }
    }
  };
  if (m === 'seiscientos') {
    for (const side of [-1, 1]) for (const [z, y, r, color] of [[zf - 0.02, 0.6, 0.095, '#f4f1e2'], [-zf + 0.02, 0.56, 0.05, '#b3201a']] as const) {
      const dir = Math.sign(z), x = side * hw * 0.62;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2;
        for (const [k, col, dz] of [[r + 0.018, CHROME, 0.03], [r, color, 0.05]] as const)
          s.quad([x, y, z + dir * dz], [x + Math.cos(a) * k, y + Math.sin(a) * k, z + dir * dz * 0.6], [x + Math.cos(b) * k, y + Math.sin(b) * k, z + dir * dz * 0.6], [x, y, z + dir * dz], col, GLASS, [x, y, 0]);
      }
    }
    front(-0.28, 0.28, 0.44, 0.46, CHROME, GLASS);
    for (const z of [zf + 0.03, -zf - 0.03]) s.box(-hw * 0.8, hw * 0.8, 0.3, 0.37, z - 0.03, z + 0.03, CHROME, GLASS);
    plate(rear, 0.4);
  } else {
    const F = FACES[m], h = F.lamp, y = nose - h, g = F.grille, low = c.sill + 0.08;
    /** Cuadrilátero simétrico respecto al eje, con distinto ancho arriba y abajo. */
    const mid = (y0: number, y1: number, w0: number, w1: number, color: string, f: number, dz: number) =>
      s.quad([-cap * w0, y0, zn + dz], [cap * w0, y0, zn + dz], [cap * w1, y1, zn + dz], [-cap * w1, y1, zn + dz], color, f);
    if (F.raw) mid(c.sill + 0.05, low + F.intake[0] + 0.03, 0.97, 0.97, TRIM, MATTE, -0.003);
    mid(low, low + F.intake[0], F.intake[1] * 0.92, F.intake[1], DARK, MATTE, 0.001);
    // --- parrilla ---
    const gy0 = nose - g.y1, gy1 = nose - g.y0, wide = (k: number) => lerp(g.bottom, g.top, k);
    if (g.frame) mid(gy0 - 0.012, gy1 + 0.008, g.bottom + 0.02, g.top + 0.02, CHROME, GLASS, 0.001);
    mid(gy0, gy1, g.bottom, g.top, g.fill === 'lisa' ? TRIM : DARK, GLASS, 0.003);
    if (g.fill === 'lamas') for (const k of [0.25, 0.5, 0.75]) mid(lerp(gy0, gy1, k) - 0.006, lerp(gy0, gy1, k) + 0.006, wide(k), wide(k), '#5b6064', GLASS, 0.005);
    else if (g.fill === 'barras') for (let i = -4; i <= 4; i++) {
      const u = i / 5, x0 = cap * g.bottom * u, x1 = cap * g.top * u;
      s.quad([x0 - 0.007, gy0 + 0.01, zn + 0.005], [x0 + 0.007, gy0 + 0.01, zn + 0.005], [x1 + 0.007, gy1 - 0.01, zn + 0.005], [x1 - 0.007, gy1 - 0.01, zn + 0.005], '#777c80', GLASS);
    } else if (g.fill === 'malla') for (let i = -3; i <= 3; i++) for (const k of [0.3, 0.7]) {
      const x = (cap * wide(k) * i) / 3.8, q = lerp(gy0, gy1, k);
      front(x - 0.026, x + 0.026, q - 0.006, q + 0.006, '#4a4e52', GLASS, 0.005);
    }
    if (g.fill !== 'lisa') front(-0.045, 0.045, lerp(gy0, gy1, 0.5) - 0.03, lerp(gy0, gy1, 0.5) + 0.03, CHROME, GLASS, 0.007);
    // --- faros ---
    lamp(0, bus ? 0.12 : F.light === 'cejas' ? 0.26 : 0.36, y, nose, cap * F.inner, '#39424a');
    for (const side of [-1, 1]) {
      const at = (u: number) => side * cap * lerp(F.inner, 1, u);
      /** Trozo encendido: `u` a lo ancho del faro desde el centro del coche, `v` a lo alto. */
      const lit = (u0: number, u1: number, v0: number, v1: number, color = '#ffffff') => front(at(u0), at(u1), y + h * v0, y + h * v1, color, MATTE, 0.006);
      if (F.light === 'focos') { lit(0.1, 0.45, 0.22, 0.8); lit(0.55, 0.88, 0.22, 0.8); } else if (F.light === 'ele') { lit(0.08, 0.2, 0.12, 0.88); lit(0.2, 0.9, 0.12, 0.28); lit(0.4, 0.75, 0.42, 0.82, '#dfe6ea'); }
      else if (F.light === 'linea') { lit(0.04, 0.96, 0.78, 0.94); lit(0.15, 0.48, 0.15, 0.62, '#dfe6ea'); lit(0.56, 0.86, 0.15, 0.62, '#dfe6ea'); }
      else if (F.light === 'trazos') { for (const u of [0.1, 0.4, 0.7]) lit(u, u + 0.2, 0.2, 0.82); }
      else { lit(0.12, 0.88, 0.8, 0.92); lit(0.15, 0.85, 0.28, 0.68, '#dfe6ea'); }
      if (F.fog) front(side * cap * 0.79, side * cap * 0.9, low + 0.02, low + 0.09, '#dfe3e4', GLASS, 0.004);
    }
    // la matrícula va entre la parrilla y la entrada de aire, o sobre ella si no hay sitio
    plate(front, Math.max(c.sill + 0.05, Math.min(low + F.intake[0] + 0.015, gy0 - 0.13)));
    const rt = c.deck - 0.1;
    if (c.tail === 'alto') lamp(c.L, 0.14, rt - 0.3, rt, cap * 0.76, '#b3150f');
    else lamp(c.L, 0.3, rt - 0.14, rt, cap * 0.5, '#b3150f');
    rear(-cap * 0.8, cap * 0.8, c.sill + 0.07, c.sill + 0.17, TRIM);
    plate(rear, lerp(c.sill, rt, 0.42));
  }

  // ---- costados: pasos de rueda, puertas, tiradores, retrovisores ----
  for (const side of [-1, 1]) {
    for (const z of axle) {
      const R = c.wheel * 1.17, x = side * (half(zf - z) + 0.003);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, b = ((i + 1) / 16) * Math.PI * 2;
        const q = (k: number): P3 => [x, Math.max(c.sill - 0.01, c.wheel + Math.sin(k) * R), z + Math.cos(k) * R];
        s.quad([x, c.wheel, z], q(a), q(b), [x, c.wheel, z], '#0d0d0e', MATTE, [0, c.wheel, z]);
      }
    }
    if (bus) {
      // puertas y banda; las puertas van a la derecha (hacia la acera)
      if (side < 0) for (const d of [0.55, 5.6]) for (const k of [0, 0.62]) s.quad([side * (hw + 0.012), 0.36, zf - d - k], [side * (hw + 0.012), 0.36, zf - d - k - 0.58], [side * (hw + 0.012), 2.55, zf - d - k - 0.58], [side * (hw + 0.012), 2.55, zf - d - k], PANE, GLASS);
      s.quad([side * (hw + 0.006), 0.95, zf - 1.9], [side * (hw + 0.006), 0.95, -zf + 0.3], [side * (hw + 0.006), 1.1, -zf + 0.3], [side * (hw + 0.006), 1.1, zf - 1.9], '#f2f2ee');
      s.box(side * (hw + 0.06) - 0.06, side * (hw + 0.06) + 0.06, 1.9, 2.35, zf + 0.02, zf + 0.16, DARK);
      continue;
    }
    const seams = m === 'seiscientos' ? [0.02, 0.56] : m === 'reparto' ? [0.03, 0.27] : [0.03, 0.44, 0.78];
    const y1 = c.belt - 0.06, y0 = c.sill + 0.12;
    for (const u of seams) {
      const d = lerp(c.ws + 0.1, c.rg, u), x = side * (half(d) + 0.002);
      s.quad([x, y0, fromNose(d)], [x, y0, fromNose(d + 0.012)], [x - side * 0.02, y1, fromNose(d + 0.012)], [x - side * 0.02, y1, fromNose(d)], '#2a2a2a');
    }
    for (const u of seams.slice(1)) {
      const d = lerp(c.ws + 0.1, c.rg, u) - 0.2, x = side * (half(d) + 0.01);
      s.box(Math.min(x, x - side * 0.02), Math.max(x, x - side * 0.02), y1 - 0.09, y1 - 0.06, fromNose(d + 0.14), fromNose(d), m === 'seiscientos' ? CHROME : '#ffffff', PAINT);
    }
    const dm = lerp(c.ws, c.rg, 0.1), mx = side * (hw + 0.04);
    if (m !== 'seiscientos') s.box(mx - 0.09, mx + 0.09, c.belt + 0.02, c.belt + 0.16, fromNose(dm + 0.1), fromNose(dm), '#ffffff', PAINT);
  }

  // ---- lo propio de cada uno ----
  if (m === 'taxi') { // rótulo del techo con la luz verde de «libre»
    const z = fromNose(c.r0 + 0.25);
    s.box(-0.24, 0.24, c.H, c.H + 0.13, z - 0.08, z + 0.08, '#f4f4f0');
    s.box(0.25, 0.32, c.H, c.H + 0.1, z - 0.04, z + 0.04, '#27d267', GLASS);
    s.quad([-0.17, c.H + 0.035, z + 0.083], [0.17, c.H + 0.035, z + 0.083], [0.17, c.H + 0.095, z + 0.083], [-0.17, c.H + 0.095, z + 0.083], '#1a1a1a');
  } else if (m === 'policia') {
    const z = fromNose(c.r0 + 0.45);
    s.box(-0.62, 0.62, c.H + 0.02, c.H + 0.12, z - 0.12, z + 0.12, '#1d55d6', GLASS);
    s.box(-0.13, 0.13, c.H + 0.02, c.H + 0.13, z - 0.13, z + 0.13, '#e9ecef');
    for (const side of [-1, 1]) for (let i = 0; i < 12; i++) { // damero azul en los costados
      const d = (k: number) => 0.95 + (k * (c.L - 1.75)) / 12, k = i % 2, x = (q: number) => side * (half(q) + 0.006), y = 0.7 + k * 0.12;
      s.quad([x(d(i)), y, fromNose(d(i))], [x(d(i + 1)), y, fromNose(d(i + 1))], [x(d(i + 1)), y + 0.12, fromNose(d(i + 1))], [x(d(i)), y + 0.12, fromNose(d(i))], '#1b48b0');
    }
  } else if (m === 'todocamino' || m === 'furgoneta') {
    for (const side of [-1, 1]) s.box(side * (wt - 0.1) - 0.02, side * (wt - 0.1) + 0.02, c.H, c.H + 0.045, fromNose(c.r1 - 0.1), fromNose(c.r0 + 0.2), m === 'todocamino' ? CHROME : TRIM);
  } else if (bus) {
    s.quad([-0.85, 2.72, zf - 0.13], [0.85, 2.72, zf - 0.13], [0.85, 2.95, zf - 0.18], [-0.85, 2.95, zf - 0.18], '#17181a', GLASS);
    for (let i = 0; i < 7; i++) s.quad([-0.6 + i * 0.17, 2.78, zf - 0.12], [-0.5 + i * 0.17, 2.78, zf - 0.12], [-0.5 + i * 0.17, 2.89, zf - 0.15], [-0.6 + i * 0.17, 2.89, zf - 0.15], '#ffb21a');
    s.box(-0.8, 0.8, c.H, c.H + 0.22, -zf + 1.2, -zf + 3.6, '#d9d9d4');
  }

  if (wheels) for (const side of [-1, 1]) for (const z of axle) wheelShell(s, side * (half(zf - z) + 0.012), z, c.wheel, side);
  return s.build();
}

const cache = new Map<string, THREE.BufferGeometry>();
const once = (key: string, make: () => THREE.BufferGeometry) => {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
};
/** Geometría de un modelo (se crea una vez y la comparten el tráfico, los aparcados y el jugador). */
export const carGeometry = (m: CarModel = 'utilitario', wheels = true) => once(`${m}|${wheels}`, () => buildCar(m, wheels));
/** Rueda suelta de un modelo, para que gire y vire en el coche del jugador. `side`: 1 izquierda, -1 derecha. */
export const wheelGeometry = (m: CarModel, side: 1 | -1) => once(`${m}|rueda${side}`, () => {
  const s = new Shell(), r = CARS[m].wheel;
  wheelShell(s, side * r * 0.31, 0, r, side);
  return s.build().translate(0, -r, 0);
});

/** Versión sencilla para los aparcados lejanos: dos cajas y las ruedas. */
export const farCarGeometry = (m: CarModel) => once(`${m}|lejos`, () => {
  const c = CARS[m], s = new Shell(), zf = c.L / 2, hw = c.W / 2, z = (d: number) => zf - d;
  s.box(-hw, hw, c.sill, c.belt, -zf, zf, '#ffffff', PAINT);
  const b = [c.ws, c.rg].map(z), t = [c.r0, c.r1].map(z), y = c.belt, wt = hw - 0.18, wb = hw - 0.08;
  s.quad([-wt, c.H, t[0]], [wt, c.H, t[0]], [wt, c.H, t[1]], [-wt, c.H, t[1]], '#ffffff', PAINT);
  for (const side of [-1, 1]) s.quad([side * wb, y, b[0]], [side * wt, c.H, t[0]], [side * wt, c.H, t[1]], [side * wb, y, b[1]], PANE, GLASS);
  for (const i of [0, 1]) s.quad([-wb, y, b[i]], [wb, y, b[i]], [wt, c.H, t[i]], [-wt, c.H, t[i]], PANE, GLASS);
  for (const side of [-1, 1]) for (const d of [c.front, c.front + c.wb]) s.box(side * hw - 0.09, side * hw + 0.02 * side, 0, c.wheel * 2, z(d) - c.wheel, z(d) + c.wheel, '#141414');
  return s.build();
});

/** Material de los coches: solo la chapa toma el color de cada uno, y chapa y cristales reflejan el cielo. */
export function carMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    lit(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFinish;\nvarying float vFinish;')
      .replace('#include <color_vertex>', `vFinish = aFinish;
vColor = vec4(color, 1.0);
#ifdef USE_INSTANCING_COLOR
if (aFinish > 0.5 && aFinish < 1.5) vColor.rgb *= instanceColor.rgb;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFinish;')
      .replace('#include <opaque_fragment>', `if (vFinish > 0.5) {
  vec3 v = normalize(vViewPosition), up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float h = dot(reflect(-v, normal), up);
  vec3 sky = h > 0.0 ? mix(vec3(0.95, 0.83, 0.66), vec3(0.42, 0.6, 0.85), smoothstep(0.0, 0.8, h)) : vec3(0.2, 0.18, 0.16);
  float f = pow(1.0 - max(dot(v, normal), 0.0), 4.0);
  outgoingLight += sky * (vFinish > 1.5 ? 0.12 + 0.6 * f : 0.05 + 0.4 * f);
}
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'salmantica-car-1';
  return mat;
}
