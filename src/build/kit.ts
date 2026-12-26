import { Builder, shade } from './builder';
import {
  Frame, archRise, arcadeWall, box, disc, fill, gable, lathe, panel, surround, type ArchKind, type Opening,
} from './frame';

/**
 * Kit de piezas de arquitectura salmantina. Cada pieza se dibuja en un marco de fachada (Frame) y se reutiliza en
 * todos los edificios: las recetas de landmarks.ts y los estilos de styles.ts solo dicen cuáles, cuántas y dónde.
 */
export interface Inks {
  /** Sillería con textura (UV en metros). */
  stone: Builder;
  /** Relieve menudo de piedra (recercados, balcones, vieiras): misma textura, pero no proyecta sombra. */
  trim: Builder;
  /** Labra plateresca (UV en metros): grutescos tallados en la propia textura. */
  carved: Builder;
  /** Color liso, sin textura: vidrio, hierro, madera. */
  plain: Builder;
}

export const INK = {
  glass: '#39424e', dark: '#2a241d', wood: '#5b3f2a', iron: '#26282a', bronze: '#6f6a4c', gold: '#d9b25a', lead: '#8f9499', white: '#efe9da',
} as const;

export interface WindowOpts {
  kind?: ArchKind;
  /** Reja de hierro. */
  grille?: boolean;
  /** Parteluces: cuántos vanos separa. */
  lights?: number;
  /** Remate: guardapolvo recto o frontón. */
  head?: 'none' | 'lintel' | 'pediment';
  balcony?: boolean;
  frame?: number;
  glass?: string;
}

/** Ventana centrada en u, con la base en v: vidrio, recercado, parteluces, reja, frontón y balcón. */
export function windowAt(k: Inks, f: Frame, u: number, v: number, w: number, h: number, color: string, o: WindowOpts = {}) {
  const { kind = 'flat', grille, lights = 1, head = 'none', balcony = false, frame = 0.2, glass = INK.glass } = o;
  const op: Opening = { uc: u, w, v0: v, vs: v + Math.max(0.2, h - archRise(kind, w)), kind };
  const seg = w > 2 ? 12 : 8;
  fill(k.plain, f, op, 0.03, glass, seg);
  surround(k.trim, f, op, frame, 0, 0.14, color, seg, false);
  const mull = lights > 1 ? shade(color, 0.92) : INK.wood;
  if (lights > 1 || kind === 'flat') {
    const n = Math.max(2, lights), t = lights > 1 ? 0.07 : 0.04;
    for (let i = 1; i < n; i++) {
      const x = u - w / 2 + (w * i) / n;
      if (lights > 1) box(k.trim, f, x - t, x + t, v, op.vs, 0, 0.09, mull);
      else panel(k.plain, f, x - t, x + t, v, op.vs, 0.06, mull);
    }
  }
  if (lights > 1 && kind !== 'flat') {
    // tracería: un arquillo por vano y un óculo en el tímpano
    const lw = w / lights;
    for (let i = 0; i < lights; i++) surround(k.trim, f, { uc: u - w / 2 + lw * (i + 0.5), w: lw * 0.72, v0: op.vs - 0.05, vs: op.vs, kind }, lw * 0.12, 0, 0.08, mull, 6, false);
    disc(k.trim, f, u, op.vs + archRise(kind, w) * 0.62, w * 0.13, 0.08, mull, 8);
  }
  if (!balcony) box(k.trim, f, u - w / 2 - frame - 0.08, u + w / 2 + frame + 0.08, v - 0.18, v, 0, 0.24, color);
  const top = v + h + frame;
  if (head === 'lintel') box(k.trim, f, u - w / 2 - 0.35, u + w / 2 + 0.35, top, top + 0.18, 0, 0.35, color);
  if (head === 'pediment') {
    box(k.trim, f, u - w / 2 - 0.4, u + w / 2 + 0.4, top, top + 0.14, 0, 0.32, color);
    gable(k.trim, f, u - w / 2 - 0.4, u + w / 2 + 0.4, top + 0.14, w * 0.4, 0, 0.3, color);
  }
  if (grille) {
    const n = Math.max(3, Math.round(w / 0.28));
    for (let i = 0; i <= n; i++) { const x = u - w / 2 + (w * i) / n; panel(k.plain, f, x - 0.018, x + 0.018, v, v + h, 0.2, INK.iron); }
    for (const t of [0.12, 0.5, 0.88]) panel(k.plain, f, u - w / 2 - 0.05, u + w / 2 + 0.05, v + h * t - 0.02, v + h * t + 0.02, 0.21, INK.iron);
  }
  if (balcony) balconyAt(k, f, u - w / 2 - 0.4, u + w / 2 + 0.4, v, color);
}

/** Balcón de forja: losa de piedra, barrotes y pasamanos. */
export function balconyAt(k: Inks, f: Frame, u0: number, u1: number, v: number, color: string, depth = 0.6, bars = 0.2) {
  box(k.trim, f, u0, u1, v - 0.16, v, 0, depth, color);
  const n = Math.max(3, Math.round((u1 - u0) / bars));
  for (let i = 0; i <= n; i++) {
    const x = u0 + 0.04 + ((u1 - u0 - 0.08) * i) / n;
    panel(k.plain, f, x - 0.015, x + 0.015, v, v + 0.95, depth - 0.05, INK.iron);
  }
  box(k.plain, f, u0, u1, v + 0.93, v + 0.99, depth - 0.08, depth - 0.02, INK.iron);
  for (const right of [false, true]) {
    const s = f.side(right ? u1 - 0.03 : u0 + 0.03, right, 0, depth - 0.05);
    for (let i = 1; i < 3; i++) panel(k.plain, s, (s.len * i) / 3 - 0.015, (s.len * i) / 3 + 0.015, v, v + 0.95, 0, INK.iron);
    panel(k.plain, s, 0, s.len, v + 0.93, v + 0.99, 0, INK.iron);
  }
}

/** Columna con basa y capitel. */
export function column(b: Builder, f: Frame, u: number, d: number, v0: number, v1: number, r: number, color: string, seg = 10) {
  const [x, y, z] = f.pt(u, v0, d);
  const h = v1 - v0;
  lathe(b, x, y, z, [
    [r * 1.4, 0], [r * 1.4, r * 0.5], [r, r * 0.8], [r * 0.88, h - r * 1.6], [r * 1.05, h - r * 1.3], [r * 1.5, h - r * 0.4], [r * 1.5, h],
  ], seg, color);
}

/** Pináculo: basa, aguja y bola. */
export function pinnacleAt(b: Builder, x: number, y: number, z: number, h: number, color: string, r = h * 0.13) {
  lathe(b, x, y, z, [[r, 0], [r, h * 0.22], [r * 1.3, h * 0.25], [r * 0.8, h * 0.32], [r * 0.18, h * 0.86], [r * 0.45, h * 0.92], [0, h]], 4, color, Math.PI / 4);
}

/** Jarrón o bola herreriana sobre peana. */
export function ballAt(b: Builder, x: number, y: number, z: number, r: number, color: string) {
  lathe(b, x, y, z, [[r * 0.8, 0], [r * 0.8, r * 0.7], [r * 0.4, r * 0.9], [r * 0.95, r * 1.5], [r, r * 1.9], [r * 0.7, r * 2.6], [0, r * 2.9]], 8, color);
}

/** Balaustrada con pilarotes rematados (pináculo o bola) a lo largo del paño. */
export function balustrade(
  b: Builder, f: Frame, v: number, color: string,
  o: { h?: number; every?: number; finial?: 'pinnacle' | 'ball' | 'none'; d?: number; finialH?: number } = {},
) {
  const { h = 1.1, every = 4, finial = 'pinnacle', d = 0, finialH = 1.7 } = o;
  const n = Math.max(1, Math.round(f.len / every)), step = f.len / n;
  box(b, f, 0, f.len, v, v + 0.18, d - 0.3, d, color, true);
  box(b, f, 0, f.len, v + h - 0.16, v + h, d - 0.3, d, color, true);
  for (let i = 0; i <= n; i++) {
    const u = Math.min(f.len - 0.2, Math.max(0.2, i * step));
    box(b, f, u - 0.2, u + 0.2, v, v + h + 0.08, d - 0.35, d + 0.05, color, true);
    const [x, y, z] = f.pt(u, v + h + 0.08, d - 0.15);
    if (finial === 'pinnacle') pinnacleAt(b, x, y, z, finialH, color);
    else if (finial === 'ball') ballAt(b, x, y, z, 0.26, color);
    if (i === n) break;
    const m = Math.max(2, Math.round(step / 0.55));
    for (let j = 1; j < m; j++) {
      const p = i * step + (step * j) / m;
      box(b, f, p - 0.09, p + 0.09, v + 0.18, v + h - 0.16, d - 0.22, d - 0.06, color, true);
    }
  }
}

/** Crestería plateresca: candeleros y roleos calados sobre la cornisa. */
export function cresting(b: Builder, f: Frame, v: number, color: string, step = 1.6, h = 1.5) {
  const n = Math.max(1, Math.round(f.len / step)), s = f.len / n;
  box(b, f, 0, f.len, v, v + 0.2, -0.25, 0, color, true);
  for (let i = 0; i <= n; i++) {
    const [x, y, z] = f.pt(Math.min(f.len, i * s), v + 0.2, -0.12);
    pinnacleAt(b, x, y, z, h, color);
    if (i === n) break;
    surround(b, f, { uc: (i + 0.5) * s, w: s * 0.46, v0: v + 0.2, vs: v + 0.2 + h * 0.12, kind: 'round' }, s * 0.14, -0.2, -0.05, color, 6);
  }
}

/** Contrafuerte escalonado, con pináculo opcional. */
export function buttressAt(b: Builder, f: Frame, u: number, h: number, w: number, d: number, color: string, pinnacle = 0) {
  box(b, f, u - w / 2, u + w / 2, 0, h * 0.55, 0, d, color);
  box(b, f, u - w / 2, u + w / 2, h * 0.55, h, 0, d * 0.7, color);
  if (pinnacle) { const [x, y, z] = f.pt(u, h, d * 0.35); pinnacleAt(b, x, y, z, pinnacle, color, w * 0.34); }
}

/** Galería de arquillos sobre columnas, con el fondo en sombra. */
export function gallery(k: Inks, f: Frame, u0: number, u1: number, v0: number, v1: number, color: string, bay = 1.7, kind: ArchKind = 'round') {
  const n = Math.max(1, Math.round((u1 - u0) / bay)), s = (u1 - u0) / n;
  const w = s * 0.72;
  panel(k.plain, f, u0, u1, v0, v1, 0.03, INK.dark);
  arcadeWall(k.stone, f, u0, u1, v0, v1, n, { pier: s - w, spring: Math.max(v0 + 0.4, v1 - archRise(kind, w) - 0.35), kind, d0: 0.02, d1: 0.28, color, back: false, seg: 8 });
  box(k.stone, f, u0, u1, v0, v0 + 0.75, 0, 0.36, color);
}

/** Portada: puerta con arquivoltas o recercado, columnas, entablamento, frontón y escudo. */
export interface PortalOpts {
  w?: number;
  h?: number;
  kind?: ArchKind;
  /** Arquivoltas concéntricas (románico, gótico). */
  orders?: number;
  columns?: number;
  pediment?: boolean;
  shield?: boolean;
  /** Color de las hojas. */
  door?: string;
}
export function portal(k: Inks, f: Frame, u: number, color: string, o: PortalOpts = {}) {
  const { w = 2.4, h = 4, kind = 'round', orders = 1, columns = 0, pediment = false, shield = false, door = INK.wood } = o;
  const op: Opening = { uc: u, w, v0: 0, vs: h - archRise(kind, w), kind };
  fill(k.plain, f, op, 0.04, door, 12);
  box(k.plain, f, u - 0.05, u + 0.05, 0, op.vs, 0, 0.08, shade(door, 0.6));
  // clavos de la puerta
  for (const s of [-1, 1]) for (let i = 1; i < 5; i++) panel(k.plain, f, u + s * w * 0.08, u + s * w * 0.42, (op.vs * i) / 5 - 0.03, (op.vs * i) / 5 + 0.03, 0.07, shade(door, 0.7));
  let half = w / 2;
  for (let i = 0; i < orders; i++) {
    const t = 0.32;
    surround(k.stone, f, { uc: u, w: half * 2, v0: 0, vs: op.vs, kind }, t, 0, 0.16 + i * 0.16, shade(color, i % 2 ? 0.93 : 1.04), 14);
    half += t;
  }
  let top = op.vs + archRise(kind, half * 2) + (kind === 'flat' ? 0.32 : 0);
  if (columns) {
    const d = 0.55 + orders * 0.12;
    for (const s of [-1, 1]) for (let i = 0; i < columns; i++) {
      const c = u + s * (half + 0.4 + i * 0.8);
      box(k.stone, f, c - 0.32, c + 0.32, 0, 0.9, 0, d + 0.3, color);
      column(k.stone, f, c, d, 0.9, top, 0.2, color);
    }
    half += columns * 0.8 + 0.2;
    box(k.stone, f, u - half - 0.2, u + half + 0.2, top, top + 0.6, 0, d + 0.35, color);
    top += 0.6;
  }
  if (pediment) { gable(k.stone, f, u - half - 0.2, u + half + 0.2, top, half * 0.45, 0, 0.6, color); top += half * 0.45; }
  if (shield) coatOfArms(k.stone, f, u, top + 1.1, 0.75, shade(color, 1.05));
  return top;
}

/** Escudo de piedra con corona. */
export function coatOfArms(b: Builder, f: Frame, u: number, v: number, r: number, color: string) {
  box(b, f, u - r * 0.8, u + r * 0.8, v - r * 0.4, v + r, 0, 0.22, color);
  disc(b, f, u, v - r * 0.35, r * 0.8, 0.22, color, 12);
  disc(b, f, u, v + r * 0.2, r * 0.45, 0.3, shade(color, 0.86), 10);
  for (let i = -1; i <= 1; i++) box(b, f, u + i * r * 0.5 - r * 0.14, u + i * r * 0.5 + r * 0.14, v + r, v + r * 1.4, 0, 0.26, color);
}

/** Escudo con corona real en relieve. */
export function crownedShield(k: Inks, f: Frame, u: number, v: number, r: number, color: string) {
  coatOfArms(k.trim, f, u, v, r, color);
  const [x, y, z] = f.pt(u, v + r * 1.02, Math.min(0.12, 0.5 - r * 0.85)); // las grandes, medio embutidas en el muro
  lathe(k.trim, x, y, z, [[r * 0.62, 0], [r * 0.62, r * 0.16], [r * 0.85, r * 0.5], [r * 0.3, r * 0.62], [0, r * 0.8]], 10, color);
}

/** Medallón con busto en relieve. */
function medallion(k: Inks, f: Frame, u: number, v: number, r: number, color: string) {
  disc(k.trim, f, u, v, r, 0.24, shade(color, 1.06), 20);
  disc(k.carved, f, u, v, r * 0.82, 0.27, shade(color, 0.86), 18);
  const [x, y, z] = f.pt(u, v - r * 0.5, 0.2);
  lathe(k.trim, x, y, z, [[r * 0.42, 0], [r * 0.36, r * 0.4], [r * 0.14, r * 0.52], [r * 0.24, r * 0.72], [r * 0.2, r * 0.98], [0, r * 1.08]], 8, color);
}

/** Hornacina avenerada con figura. */
function niche(k: Inks, f: Frame, u: number, v: number, w: number, h: number, color: string) {
  const op: Opening = { uc: u, w, v0: v, vs: v + h - w / 2, kind: 'round' };
  fill(k.trim, f, op, 0.2, shade(color, 0.7), 10);
  surround(k.trim, f, op, w * 0.16, 0.1, 0.4, shade(color, 1.06), 10, false);
  shell(k.trim, f.out(0.2), u, op.vs + w * 0.18, w * 0.24, color);
  const [x, y, z] = f.pt(u, v, 0.26);
  lathe(k.trim, x, y, z, [[w * 0.24, 0], [w * 0.17, h * 0.36], [w * 0.21, h * 0.56], [w * 0.08, h * 0.62], [w * 0.12, h * 0.7], [0, h * 0.78]], 7, shade(color, 1.05));
}

/** Friso tallado entre dos molduras. */
export function frieze(k: Inks, f: Frame, u0: number, u1: number, v: number, h: number, color: string, d = 0.32) {
  box(k.carved, f, u0, u1, v - h / 2, v + h / 2, 0, d, color);
  for (const s of [-1, 1]) box(k.trim, f, u0 - 0.1, u1 + 0.1, v + s * h * 0.5 - 0.07, v + s * h * 0.5 + 0.07, 0, d + 0.18, shade(color, 1.07));
}

/** Qué lleva el centro de cada recuadro: escudo coronado, medallón, hornacina o solo labra. */
export type Motif = 'shield' | 'medallion' | 'niche' | 'carving';

/**
 * Tapiz plateresco: fondo de grutescos tallados, calles separadas por pilastrillas y cuerpos por frisos. `widths` son
 * los anchos relativos de las calles y `rows` los motivos de cada cuerpo, de abajo arriba.
 */
export function plateresque(k: Inks, f: Frame, u0: number, u1: number, v0: number, v1: number, color: string, rows: readonly (readonly Motif[])[], widths?: readonly number[]) {
  const lt = shade(color, 1.07);
  panel(k.carved, f, u0, u1, v0, v1, 0.12, color);
  const cols = rows[0].length, w = widths ?? Array.from({ length: cols }, () => 1), total = w.reduce((a, b) => a + b, 0);
  const edge = [u0];
  for (const q of w) edge.push(edge[edge.length - 1] + (q / total) * (u1 - u0));
  for (const u of edge) {
    box(k.carved, f, u - 0.15, u + 0.15, v0, v1, 0, 0.34, lt);
    for (const s of [-1, 1]) box(k.trim, f, u + s * 0.15 - 0.03, u + s * 0.15 + 0.03, v0, v1, 0, 0.38, lt);
  }
  const rh = (v1 - v0) / rows.length;
  rows.forEach((row, r) => {
    const v = v0 + r * rh, m = v + rh / 2;
    frieze(k, f, u0 - 0.2, u1 + 0.2, v, Math.min(0.55, rh * 0.16), color, 0.4);
    row.forEach((motif, c) => {
      const u = (edge[c] + edge[c + 1]) / 2, s = Math.min(edge[c + 1] - edge[c], rh * 0.95);
      if (motif === 'shield') crownedShield(k, f.out(0.12), u, m - s * 0.08, s * 0.4, lt);
      else if (motif === 'medallion') medallion(k, f, u, m, s * 0.38, lt);
      else if (motif === 'niche') niche(k, f, u, v + rh * 0.2, Math.min(s * 0.62, 1.3), rh * 0.64, lt);
    });
  });
  frieze(k, f, u0 - 0.2, u1 + 0.2, v1, Math.min(0.55, rh * 0.16), color, 0.45);
}

/** Tres cuerpos genéricos con el escudo en el centro y hornacinas y medallones alternados. */
export const motifs = (cols: number, rows: number): Motif[][] =>
  Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_v, c) =>
    c === (cols - 1) / 2 ? (r === rows - 1 && rows > 1 ? 'niche' : 'shield') : (r + c) % 2 ? 'medallion' : 'niche'));

/** Espadaña: muro con `bays` huecos con campana y remate en frontón. */
export function belfryWall(k: Inks, f: Frame, u: number, v: number, w: number, h: number, bays: number, color: string, t = 0.9) {
  const bw = w / bays;
  arcadeWall(k.stone, f, u - w / 2, u + w / 2, v, v + h, bays, { pier: bw * 0.45, spring: v + h * 0.55, d0: -t, d1: 0, color });
  for (const s of [0, 1]) {
    const e = f.side(s ? u + w / 2 : u - w / 2, !!s, -t, t);
    panel(k.stone, e, 0, t, v, v + h, 0, color);
  }
  for (let i = 0; i < bays; i++) bell(k.plain, f, u - w / 2 + bw * (i + 0.5), v + h * 0.28, -t / 2, Math.min(0.45, bw * 0.24));
  box(k.stone, f, u - w / 2 - 0.25, u + w / 2 + 0.25, v + h, v + h + 0.3, -t - 0.15, 0.2, color, true);
  gable(k.stone, f, u - w / 2, u + w / 2, v + h + 0.3, w * 0.3, -t, 0, color);
  // cara trasera del frontón
  const [bx, , bz] = f.pt(u + w / 2, 0, -t);
  const back = new Frame(bx, bz, -f.dx, -f.dz, f.y0, w);
  gable(k.stone, back, 0, w, v + h + 0.3, w * 0.3, -t, 0, color);
  const [x, y, z] = f.pt(u, v + h + 0.3 + w * 0.3, -t / 2);
  cross(k.plain, x, y - 0.1, z, 1.5, f);
}

/** Campana de bronce. */
export function bell(b: Builder, f: Frame, u: number, v: number, d: number, r: number) {
  const [x, y, z] = f.pt(u, v, d);
  lathe(b, x, y, z, [[r, 0], [r * 0.8, r * 0.4], [r * 0.6, r * 1.2], [r * 0.3, r * 1.6], [0, r * 1.7]], 8, INK.bronze);
}

/** Cruz de hierro de remate. */
export function cross(b: Builder, x: number, y: number, z: number, h: number, f: Frame) {
  const o = new Frame(x, z, f.dx, f.dz, y, 1);
  box(b, o, -0.05, 0.05, 0, h, -0.05, 0.05, INK.iron, true);
  box(b, o, -h * 0.24, h * 0.24, h * 0.62, h * 0.62 + 0.1, -0.05, 0.05, INK.iron, true);
}

/** Reloj de fachada. */
export function clock(k: Inks, f: Frame, u: number, v: number, r: number, color: string) {
  disc(k.stone, f, u, v, r * 1.25, 0.08, shade(color, 1.05), 18);
  disc(k.plain, f, u, v, r, 0.12, INK.white, 18);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; disc(k.plain, f, u + Math.sin(a) * r * 0.8, v + Math.cos(a) * r * 0.8, r * 0.06, 0.14, INK.iron, 4); }
  box(k.plain, f, u - r * 0.05, u + r * 0.05, v, v + r * 0.7, 0.12, 0.16, INK.iron);
  box(k.plain, f, u - r * 0.45, u, v - r * 0.05, v + r * 0.05, 0.12, 0.16, INK.iron);
}

/** Pórtico neoclásico: escalinata, columnas gigantes, entablamento y frontón. */
export function portico(k: Inks, f: Frame, u: number, w: number, h: number, color: string, cols = 4, depth = 2.6) {
  const steps = 5, sh = 0.18;
  for (let i = 0; i < steps; i++) box(k.stone, f, u - w / 2 - 1.6 + i * 0.3, u + w / 2 + 1.6 - i * 0.3, i * sh, (i + 1) * sh, 0, depth + 2 - i * 0.35, shade(color, 0.97));
  const v = steps * sh;
  for (let i = 0; i < cols; i++) column(k.stone, f, u - w / 2 + 0.7 + ((w - 1.4) * i) / (cols - 1), depth - 0.6, v, h, h * 0.055, color, 14);
  box(k.stone, f, u - w / 2, u + w / 2, h, h + 1.3, 0, depth, color);
  box(k.stone, f, u - w / 2 - 0.3, u + w / 2 + 0.3, h + 1.3, h + 1.65, 0, depth + 0.3, color);
  gable(k.stone, f, u - w / 2 - 0.3, u + w / 2 + 0.3, h + 1.65, w * 0.2, 0, depth, color);
  portal(k, f.sub(u, 0, v), 0, color, { w: 2.6, h: Math.min(5, h * 0.55), kind: 'flat' });
}

/** Concha jacobea de vieira en relieve (Casa de las Conchas). */
export function shell(b: Builder, f: Frame, u: number, v: number, r: number, color: string) {
  // abanico de gajos con la charnela abajo, abombado hacia fuera
  const n = 6, spread = 0.95, hinge = f.pt(u, v - r, 0.04);
  const at = (i: number) => {
    const a = -spread + (2 * spread * i) / n;
    return f.pt(u + Math.sin(a) * r * 1.2, v - r + Math.cos(a) * r * 1.95, 0.02);
  };
  const crest = f.pt(u, v + r * 0.05, r * 0.5);
  const lt = shade(color, 1.12), dk = shade(color, 0.82);
  for (let i = 0; i < n; i++) {
    const p = at(i), q = at(i + 1), a = -spread + (2 * spread * (i + 0.5)) / n;
    const nn = [f.nx * 0.8 + f.dx * Math.sin(a) * 0.55, 0.25 * Math.cos(a), f.nz * 0.8 + f.dz * Math.sin(a) * 0.55];
    const c = i % 2 ? dk : lt;
    b.tri(...wind(crest, p, q, nn), nn, c, [0, 0, 0.2, 0, 0.1, 0.2]);
  }
  for (const i of [0, n]) {
    const s = i ? 1 : -1, nn = [f.nx * 0.8 + f.dx * s * 0.5, -0.25, f.nz * 0.8 + f.dz * s * 0.5];
    b.tri(...wind(crest, at(i), hinge, nn), nn, dk, [0, 0, 0.2, 0, 0.1, 0.2]);
  }
}
function wind(a: number[], b: number[], c: number[], n: number[]): [number[], number[], number[]] {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] >= 0 ? [a, b, c] : [a, c, b];
}

/** Barandilla horizontal sobre la cubierta y acceso opcional retranqueado. */
export function roofTerrace(b: Builder, f: Frame, hut?: [number, number, number, number]) {
  const metal = '#d1d1ce';
  const posts = Math.ceil(f.len / 1.6);
  for (let i = 0; i <= posts; i++) {
    const u = f.len * i / posts;
    box(b, f, u - 0.025, u + 0.025, 0, 1.05, -0.09, -0.04, metal, true);
  }
  for (let i = 1; i <= 8; i++) {
    const v = i * 0.13;
    box(b, f, 0, f.len, v - 0.02, v + 0.02, -0.04, 0, metal, true);
  }
  if (!hut) return;
  const [a, z, setback, h] = hut;
  const wall = f.out(-setback);
  box(b, wall, a, z, 0, h, -2, 0, '#d6a158', true);
  box(b, wall, a - 0.1, z + 0.1, h, h + 0.2, -2.1, 0.1, '#ad9472', true);
  disc(b, wall, (a + z) / 2, h / 2, 0.57, 0.01, '#eee9df');
  disc(b, wall, (a + z) / 2, h / 2, 0.51, 0.02, '#415d72');
}
