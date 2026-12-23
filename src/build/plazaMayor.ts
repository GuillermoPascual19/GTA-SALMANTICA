import type { Segment } from '../geometry';
import { groundY } from '../terrain';
import type { Building, Poly } from '../types';
import { quad, shade } from './builder';
import { arcadeWall, box, disc, Frame, lathe, panel, surround } from './frame';
import { balustrade, bell, clock, coatOfArms, column, INK, pinnacleAt, windowAt } from './kit';
import type { Paints } from './site';

/**
 * Plaza Mayor (Alberto Churriguera, 1729-1755): cuadrilátero irregular con 88 arcos, tres pisos de balcones y
 * balaustrada con pináculos; al norte el Ayuntamiento, con espadaña y reloj, y al este el Pabellón Real. Las esquinas
 * están ajustadas a las crujías de OSM, que vuelan sobre los soportales: se puede pasear por debajo.
 */
const CORNERS: [number, number][] = [[49.2, -25], [-31.1, -47.2], [-49.2, 32.6], [24.8, 51.8]]; // NE, NO, SO, SE
const SIDES = ['north', 'west', 'south', 'east'] as const;
const BAYS = 22; // por lado: 88 en total
const DEPTH = 5.6;
const ARCADE = 5.3, FLOOR = 3.5, EAVE = ARCADE + 3 * FLOOR;

/** ¿Es una de las crujías voladas de la plaza? Las sustituye este módulo. */
export function isPlazaMayorWing(b: Building) {
  return b.part === 1 && b.m > 3 && b.m < 3.6 && Math.hypot(b.r[0], b.r[1]) < 85 && b.h < 16;
}

export function buildPlazaMayor(p: Paints, walls: Segment[]) {
  const color = '#e9c88e', lt = shade(color, 1.07);
  const g = Math.min(...CORNERS.map(([x, z]) => groundY(x, z)), groundY(0, 0));
  const pier = 0.95;
  furniture(p, walls);
  CORNERS.forEach(([ax, az], s) => {
    const [bx, bz] = CORNERS[(s + 1) % 4];
    const len = Math.hypot(bx - ax, bz - az);
    const f = new Frame(ax, az, (bx - ax) / len, (bz - az) / len, g, len);
    const bay = len / BAYS;
    // soportal: arcos de medio punto con espesor, techo y medallones en las enjutas
    arcadeWall(p.stone, f, 0, len, -1, ARCADE, BAYS, { pier, spring: 3.35, d0: -0.8, d1: 0, color });
    quad(p.plain, f.pt(0, ARCADE - 0.15, -DEPTH - 2), f.pt(len, ARCADE - 0.15, -DEPTH - 2), f.pt(0, ARCADE - 0.15, -0.8), f.pt(len, ARCADE - 0.15, -0.8), [0, -1, 0], '#b99a68', [0, 0, 1, 0, 0, 1, 1, 1]);
    for (let i = 0; i <= BAYS; i++) {
      const u = i * bay;
      if (i > 0 && i < BAYS) {
        disc(p.stone, f, u, 4.35, 0.52, 0.1, lt, 14);
        disc(p.stone, f, u, 4.35, 0.36, 0.17, shade(color, 0.86), 12);
      }
      const q = [f.pt(Math.max(0, u - pier / 2), 0, 0), f.pt(Math.min(len, u + pier / 2), 0, 0), f.pt(Math.min(len, u + pier / 2), 0, -0.8), f.pt(Math.max(0, u - pier / 2), 0, -0.8)];
      for (let k = 0; k < 4; k++) walls.push({ ax: q[k][0], az: q[k][2], bx: q[(k + 1) % 4][0], bz: q[(k + 1) % 4][2] });
      box(p.stone, f, Math.max(0, u - pier / 2 - 0.06), Math.min(len, u + pier / 2 + 0.06), 3.2, 3.38, -0.85, 0.08, lt);
    }
    // tres pisos de balcones corridos
    panel(p.stone, f, 0, len, ARCADE, EAVE, 0, color);
    const special = pavilion(SIDES[s], f);
    for (let k = 0; k < 3; k++) {
      const v = ARCADE + k * FLOOR;
      box(p.stone, f, 0, len, v - 0.12, v + 0.12, 0, 0.28, lt);
      for (let i = 0; i < BAYS; i++) {
        const u = (i + 0.5) * bay;
        if (special && u > special.u0 - 0.4 && u < special.u1 + 0.4) continue;
        windowAt(p, f, u, v + 0.18, 1.15, 2.3, lt, { balcony: true, head: k === 0 ? 'pediment' : 'lintel', frame: 0.18, glass: i * 7 % 5 ? INK.glass : '#6a4a34' });
      }
    }
    for (let i = 1; i < BAYS; i++) {
      if (special && i * bay > special.u0 && i * bay < special.u1) continue;
      box(p.stone, f, i * bay - 0.16, i * bay + 0.16, ARCADE, EAVE, 0, 0.14, lt); // pilastras
    }
    box(p.stone, f, 0, len, EAVE - 0.45, EAVE, 0, 0.55, lt);
    balustrade(p.stone, f, EAVE, lt, { every: bay, finial: 'pinnacle', d: 0.35, finialH: 1.9 });
    // tejado hacia atrás y muro trasero
    const back = (u: number, v: number) => f.pt(u, v, -DEPTH - 1);
    const a0 = f.pt(0, EAVE, 0), a1 = f.pt(len, EAVE, 0), b0 = back(-DEPTH * 0.9, EAVE + 2.3), b1 = back(len + DEPTH * 0.9, EAVE + 2.3);
    const sl = Math.hypot(2.3, DEPTH + 1);
    quad(p.tiles, a0, a1, b0, b1, [(f.nx * 2.3) / sl, (DEPTH + 1) / sl, (f.nz * 2.3) / sl], '#bf7a5c', [0, 0, len / 2, 0, -DEPTH / 2, sl / 2, (len + DEPTH) / 2, sl / 2]);
    // trasera a las calles de alrededor: asoma por encima de las casas pegadas
    const [rx, , rz] = back(len + DEPTH * 0.9, 0);
    const rear = new Frame(rx, rz, -f.dx, -f.dz, g, len + DEPTH * 1.8);
    panel(p.stone, rear, 0, rear.len, ARCADE - 0.2, EAVE + 2.3, 0, shade(color, 0.95));
    box(p.stone, rear, 0, rear.len, EAVE + 1.9, EAVE + 2.3, 0, 0.4, lt);
    for (let i = 0; i < BAYS; i++) for (let k = 0; k < 3; k++) windowAt(p, rear, (rear.len * (i + 0.5)) / BAYS, ARCADE + 1 + k * 3.9, 1.1, 1.9, lt, { frame: 0.16 });
    if (special) {
      if (SIDES[s] === 'north') townHall(p, f, special.u0, special.u1, color);
      else royalPavilion(p, f, special.u0, special.u1, color);
    }
  });
}

/** Recuadros concéntricos de piedra clara del pavimento, según la ortofoto del PNOA. */
export function plazaMayorBands(): Poly[] {
  const cx = CORNERS.reduce((a, c) => a + c[0], 0) / 4, cz = CORNERS.reduce((a, c) => a + c[1], 0) / 4;
  const ring = (k: number) => CORNERS.flatMap(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
  return ([[0.7, 0.675], [0.52, 0.5], [0.24, 0.225]] as const).map(([a, b]) => ({ r: ring(a), holes: [ring(b)] }));
}

/** Farolas de fundición de cinco brazos sobre pedestal, y las terrazas con sus sombrillas. Sitios de la ortofoto. */
function furniture(p: Paints, walls: Segment[]) {
  for (const [x, z] of [[22.7, -11], [-25, 15], [8.6, 25.5], [-15.7, -23]]) {
    const y = groundY(x, z);
    box(p.stone, new Frame(x - 0.55, z + 0.55, 1, 0, y, 1.1), 0, 1.1, 0, 1.2, -1.1, 0, '#c9c2b4', true);
    for (const [a, b, c, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) walls.push({ ax: x + a * 0.55, az: z + b * 0.55, bx: x + c * 0.55, bz: z + d * 0.55 });
    lathe(p.plain, x, y + 1.2, z, [[0.3, 0], [0.16, 0.5], [0.09, 0.9], [0.07, 4], [0.12, 4.1], [0, 4.2]], 8, INK.iron);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI) / 2, r = i < 4 ? 0.85 : 0, lx = x + Math.cos(a) * r, lz = z + Math.sin(a) * r, v = y + (i < 4 ? 4.7 : 5.4);
      if (r) { const d = new Frame(x, z, Math.cos(a), Math.sin(a), y, r); panel(p.plain, d, 0, r, 4.6, 4.68, 0, INK.iron); }
      lathe(p.plain, lx, v, lz, [[0.1, 0], [0.24, 0.5]], 6, '#f3ead2');
      lathe(p.plain, lx, v + 0.5, lz, [[0.28, 0], [0.06, 0.25], [0, 0.4]], 6, INK.iron);
    }
  }
  const row = (x0: number, z0: number, x1: number, z1: number, n: number) => {
    const L = Math.hypot(x1 - x0, z1 - z0) || 1, ux = (x1 - x0) / L, uz = (z1 - z0) / L, rot = Math.atan2(uz, ux) + Math.PI / 4;
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = groundY(x, z);
      const w = 1.2;
      for (const [a, b, c, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) walls.push({ ax: x + a * w, az: z + b * w, bx: x + c * w, bz: z + d * w });
      lathe(p.plain, x, y, z, [[0.3, 0], [0.3, 0.06], [0.03, 0.08], [0.03, 2.9]], 6, '#8a8378');
      lathe(p.plain, x, y + 2.35, z, [[2.3, 0], [0, 0.75]], 4, i % 2 ? '#efe7d6' : '#e8dcc4', rot);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const tx = x + a * 0.85, tz = z + b * 0.85;
        lathe(p.plain, tx, y, tz, [[0.04, 0], [0.04, 0.72], [0.36, 0.72], [0.36, 0.76], [0, 0.76]], 8, '#b9b4aa');
        for (const s of [-1, 1]) lathe(p.plain, tx + ux * s * 0.6, y, tz + uz * s * 0.6, [[0.19, 0], [0.19, 0.45], [0, 0.45]], 6, '#7c3b33');
      }
    }
  };
  row(-19, -39, -7, -36, 4);
  row(23, -26.5, 40, -22, 5);
  row(-29, -37, -32.5, -23, 4);
  row(-37, 0, -40, 11, 3);
  row(39.5, -11, 32.5, 13, 6);
}

/** Tramo de fachada que ocupa cada pabellón (u sobre el lado). */
function pavilion(side: (typeof SIDES)[number], f: Frame): { u0: number; u1: number } | null {
  const uAt = (x: number, z: number) => (x - f.ax) * f.dx + (z - f.az) * f.dz;
  if (side === 'north') return { u0: uAt(22.8, -31), u1: uAt(-5.6, -39) };
  if (side === 'east') { const m = f.len / 2, w = (f.len / BAYS) * 1.5; return { u0: m - w, u1: m + w }; }
  return null;
}

/** Ayuntamiento: cinco arcos, columnas gigantes, balcón corrido, estatuas y espadaña con reloj y campanas. */
function townHall(p: Paints, f0: Frame, u0: number, u1: number, color: string) {
  const f = f0.sub(u0, u1 - u0).out(1.6), W = u1 - u0, lt = shade(color, 1.08), bay = W / 5, H = 17.6;
  const granite = '#cfc6b4';
  arcadeWall(p.stone, f, 0, W, -1, 6.4, 5, { pier: 1.7, spring: 3.4, d0: -1.6, d1: 0, color: granite });
  panel(p.stone, f, 0, W, 6.4, H, 0, color);
  for (const [u, right] of [[0, false], [W, true]] as const) panel(p.stone, f.side(u, right, -1.6, 1.6), 0, 1.6, 6.4, H, 0, color);
  // dos pisos con una columna entre balcones, cada uno con su entablamento
  box(p.stone, f, 0, W, 6.3, 6.7, 0, 0.8, lt);
  for (const [v0, v1] of [[6.7, 11.5], [12, H - 0.9]]) for (let i = 0; i <= 5; i++) {
    const u = Math.min(W - 0.5, Math.max(0.5, i * bay));
    box(p.stone, f, u - 0.42, u + 0.42, v0, v1, 0, 0.14, lt);
    column(p.stone, f, u, 0.45, v0, v1, 0.32, lt, 10);
  }
  box(p.stone, f, 0, W, 11.5, 12, 0, 0.85, lt);
  const flags = ['#a3286b', '#b3262b', '#d9a520', '#b3262b', '#27479a'];
  for (let i = 0; i < 5; i++) {
    const u = (i + 0.5) * bay;
    windowAt(p, f, u, 6.9, 1.5, 3, lt, { balcony: true, head: 'pediment', kind: 'flat' });
    windowAt(p, f, u, 12.2, 1.5, 2.7, lt, { balcony: true, head: 'pediment', kind: 'flat' });
    // banderas en mástil inclinado sobre el balcón alto
    for (const m of [[f.nx, 0, f.nz], [-f.nx, 0, -f.nz]]) {
      const uv = [0, 0, 1, 0, 0, 1, 1, 1];
      quad(p.plain, f.pt(u - 0.04, 12.7, 0.7), f.pt(u + 0.04, 12.7, 0.7), f.pt(u + 0.66, 15.5, 2), f.pt(u + 0.74, 15.5, 2), m, INK.iron, uv);
      quad(p.plain, f.pt(u + 0.2, 12.1, 1.2), f.pt(u + 0.75, 12.4, 1.8), f.pt(u + 0.2, 13.5, 1.1), f.pt(u + 0.68, 15.4, 1.96), m, flags[i], uv);
    }
  }
  box(p.stone, f, -0.2, W + 0.2, H - 0.9, H, 0, 1, lt);
  quad(p.roof, f.pt(0, H, 0), f.pt(W, H, 0), f.pt(0, H, -8), f.pt(W, H, -8), [0, 1, 0], '#b9a98c', [0, 0, 4, 0, 0, 2, 4, 2]);
  // balaustrada con cuatro figuras, interrumpida por la espadaña
  const c = W / 2, half = W * 0.2, d0 = -1.5, d1 = -0.3, base = H + 1.3, top = base + 4.6;
  for (const a of [0, c + half]) balustrade(p.stone, f.sub(a, c - half), H, lt, { every: bay, finial: 'none', d: 0.6 });
  for (const i of [0, 1, 4, 5]) {
    const [x, y, z] = f.pt(Math.min(W - 0.5, Math.max(0.5, i * bay)), H + 1.18, 0.45);
    lathe(p.stone, x, y, z, [[0.36, 0], [0.36, 0.25], [0.3, 0.3], [0.24, 1], [0.32, 1.55], [0.12, 1.75], [0.18, 1.9], [0.17, 2.1], [0, 2.22]], 8, lt);
  }
  // espadaña (1852): basamento con el reloj, tres huecos con campanas entre volutas, copete, jarrones y mástil
  box(p.stone, f, c - half, c + half, H, base, d0, d1, color, true);
  const w = half * 0.62, side = w * 0.62;
  arcadeWall(p.stone, f, c - w, c - w + side, base, top - 0.6, 1, { pier: side * 0.42, spring: base + 2.2, d0, d1, color });
  arcadeWall(p.stone, f, c + w - side, c + w, base, top - 0.6, 1, { pier: side * 0.42, spring: base + 2.2, d0, d1, color });
  arcadeWall(p.stone, f, c - w + side, c + w - side, base + 0.6, top, 1, { pier: 0.6, spring: base + 2.7, d0, d1: d1 + 0.15, color });
  box(p.stone, f, c - w + side, c + w - side, base, base + 0.6, d0, d1 + 0.15, color, true);
  for (const s of [-1, 1]) {
    bell(p.plain, f, c + s * (w - side / 2), base + 1.5, (d0 + d1) / 2, 0.36);
    panel(p.stone, f.side(c + s * w, s > 0, d0, d1 - d0), 0, d1 - d0, base, top - 0.6, 0, color);
    const lo = c + Math.min(s * w, s * (w - side)), hi = c + Math.max(s * w, s * (w - side));
    box(p.stone, f, lo - 0.15, hi + 0.15, top - 0.6, top, d0 - 0.15, d1 + 0.2, lt, true);
    // voluta: perfil cóncavo que baja del cuerpo de campanas al basamento
    const at = (k: number): [number, number] => [w + (half - w) * k, 0.5 + 2.9 * (1 - k) ** 2.4];
    for (let k = 0; k < 8; k++) {
      const [a, h] = at(k / 8), [b, g] = at((k + 1) / 8), l = c + Math.min(s * a, s * b), r = c + Math.max(s * a, s * b);
      box(p.stone, f, l, r, base, base + (h + g) / 2, d0 + 0.2, d1 - 0.1, lt, true);
    }
    for (const [u, v] of [[c + s * (half - 0.35), base + 0.5], [c + s * (w - 0.25), top], [c + s * (w - side), top + 0.45]]) {
      const [x, y, z] = f.pt(u, v, (d0 + d1) / 2);
      lathe(p.stone, x, y, z, [[0.24, 0], [0.12, 0.2], [0.34, 0.6], [0.28, 0.85], [0.1, 1], [0.13, 1.15], [0, 1.4]], 8, lt);
    }
  }
  bell(p.plain, f, c, base + 1.9, (d0 + d1) / 2, 0.52);
  clock(p, f.out(d1 + 0.15), c, base - 0.1, 0.55, color);
  box(p.stone, f, c - w + side - 0.2, c + w - side + 0.2, top, top + 0.45, d0 - 0.2, d1 + 0.35, lt, true);
  const [x, y, z] = f.pt(c, top + 0.45, (d0 + d1) / 2);
  lathe(p.stone, x, y, z, [[0.85, 0], [0.75, 0.5], [0.4, 0.85], [0, 1]], 10, lt);
  lathe(p.plain, x, y + 0.9, z, [[0.06, 0], [0.03, 5]], 6, INK.iron);
}

/**
 * Pabellón Real: tres vanos con el gran arco de San Fernando en el centro, medallón y escudos arriba, y una peineta
 * de flancos cóncavos con hornacina y jarrones, que sobresale de la balaustrada.
 */
function royalPavilion(p: Paints, f0: Frame, u0: number, u1: number, color: string) {
  const f = f0.sub(u0, u1 - u0).out(0.35), W = u1 - u0, c = W / 2, lt = shade(color, 1.08);
  const half = 3, w = 4.4, spring = 5.6;
  arcadeWall(p.stone, f, c - half, c + half, -1, 8.6, 1, { pier: half * 2 - w, spring, d0: -1.4, d1: 0, color, seg: 16 });
  panel(p.stone, f, c - half, c + half, 8.6, EAVE, 0, color);
  for (const s of [-1, 1]) {
    const a = s < 0 ? 0 : c + half, b = s < 0 ? c - half : W;
    panel(p.stone, f, a, b, -1, EAVE, 0, color);
    column(p.stone, f, c + s * (half - 0.35), 0.4, 0, 8.6, 0.3, lt);
    disc(p.stone, f, c + s * (half + 0.6), 6.8, 0.5, 0.12, lt, 14);
    windowAt(p, f, c + s * 1.9, ARCADE + 2 * FLOOR + 0.18, 0.9, 2.3, lt, { balcony: true, frame: 0.14 });
    coatOfArms(p.stone, f, c + s * (half + 0.55), ARCADE + 2 * FLOOR + 1.2, 0.8, lt);
  }
  box(p.stone, f, c - half - 0.3, c + half + 0.3, 8.6, 9, 0, 0.7, lt);
  windowAt(p, f, c, 9.1, 1.7, 2.6, lt, { balcony: true, head: 'pediment' });
  coatOfArms(p.stone, f, c, ARCADE + 2 * FLOOR + 1.4, 1, lt);
  box(p.stone, f, -0.1, W + 0.1, EAVE - 0.45, EAVE + 1.15, -0.8, 0.6, lt, true);
  // peineta: el ancho se estrecha en curva
  const v0 = EAVE + 1.15, H = 3.6, N = 7, at = (t: number) => 1.75 + (W / 2 - 2) * (1 - t) ** 2.4;
  for (let i = 0; i < N; i++) {
    const m = (at(i / N) + at((i + 1) / N)) / 2;
    box(p.stone, f, c - m, c + m, v0 + (H * i) / N, v0 + (H * (i + 1)) / N, -0.7, 0.2, color, true);
  }
  surround(p.stone, f.out(0.2), { uc: c, w: 1.5, v0: v0 + 0.4, vs: v0 + H - 0.5, kind: 'round' }, 0.25, 0, 0.25, lt, 12);
  coatOfArms(p.stone, f.out(0.2), c, v0 + 1.7, 0.65, shade(color, 0.88));
  box(p.stone, f, c - 2.2, c + 2.2, v0 + H, v0 + H + 0.35, -0.9, 0.5, lt, true);
  box(p.stone, f, c - 0.9, c + 0.9, v0 + H + 0.35, v0 + H + 1, -0.6, 0.2, color, true);
  for (const [u, v, h] of [[c - 1.8, H + 0.35, 1.7], [c + 1.8, H + 0.35, 1.7], [c, H + 1, 2.3]]) { const [x, y, z] = f.pt(u, v0 + v, -0.2); pinnacleAt(p.stone, x, y, z, h, lt, 0.32); }
}
