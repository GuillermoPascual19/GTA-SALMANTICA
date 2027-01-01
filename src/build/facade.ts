import { groundY } from '../terrain';
import { hash, pick, quad, shade, type Builder } from './builder';
import { WALLS, type Ficha, type Joinery } from './ficha';
import { arcadeWall, archRise, box, panel, type Frame } from './frame';
import { STONE } from './looks';
import { tileUV, type Tile } from './openings';
import { assignLocales, fitShops, rotuloOf, type Placed, type ShopSigns } from './shops';
import type { Local } from '../types';
import { pointInRing } from '../geometry';
import type { PhotoWalls } from './photos';
import type { Face, Paints, Site, Solid } from './site';

/**
 * Viste los edificios corrientes a partir de su ficha: reparte los vanos en la fachada (aunque el Catastro la parta en
 * varios tramos) y pone en cada uno su hueco, con balcones, miradores y terrazas de bulto en las caras a la calle.
 */

/** Alto de las plantas bajas con comercio: con menos, puertas y escaparates quedan enanos al lado de una persona. */
export const SHOP_H = 4.2;
const FLOOR_H = 3.1;
const AWNING = ['#e8dcc2', '#e3cfa4', '#d9b27c', '#efe6d4', '#8a3f38'];
const PARAPET = ['#ece6da', '#e2d8c6', '#d9cdb8'];

/** Reparto en altura: alto del bajo, plantas por encima y alto de cada una. */
export function floorPlan(h: number, floors: number, ground: string) {
  if (h < 5.4 && floors < 2) return { low: h, n: 0, fh: 0 };
  const shop = /[cCs]/.test(ground) && h >= 6;
  const low = shop ? SHOP_H : Math.min(3.4, h * 0.55);
  const up = h - low;
  let n = floors - 1;
  // el Catastro cuenta plantas, pero la altura es la medida: si no casan, manda la altura
  if (!(n >= 1) || up / n < 2.5 || up / n > 4.3) n = Math.max(1, Math.round(up / FLOOR_H));
  return { low, n, fh: up / n };
}

interface Member { a: Face; u0: number; u1: number }
interface Front { f: Frame; members: Member[]; u0: number; u1: number; street: number; shops?: Placed[]; free?: [number, number] }
interface Job { seen: Front[]; back: Front[]; main: Front | null; ficha: Ficha; bay: number; seed: number; old: boolean; joinery: Joinery; solids: readonly Solid[]; ghost: boolean }

/** Agrupa los paños a la calle que están en el mismo plano (con retranqueos de hasta 60 cm) y se tocan. */
function fronts(site: Site, faces: readonly Face[]): Front[] {
  const out: Front[] = [];
  const left = [...faces].sort((a, b) => b.f.len - a.f.len);
  while (left.length) {
    const seed = left.shift()!, { f } = seed;
    const front: Front = { f, members: [{ a: seed, u0: 0, u1: f.len }], u0: 0, u1: f.len, street: Infinity };
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const o = left[i], rx = o.f.ax - f.ax, rz = o.f.az - f.az;
        if (o.f.nx * f.nx + o.f.nz * f.nz < 0.985 || Math.abs(rx * f.nx + rz * f.nz) > 0.6) continue;
        const u0 = rx * f.dx + rz * f.dz, u1 = u0 + o.f.len;
        if (u0 > front.u1 + 0.5 || u1 < front.u0 - 0.5) continue;
        front.members.push({ a: o, u0, u1 });
        front.u0 = Math.min(front.u0, u0); front.u1 = Math.max(front.u1, u1);
        left.splice(i--, 1);
        grew = true;
      }
    }
    const [x, , z] = f.pt((front.u0 + front.u1) / 2, 0, 1);
    front.street = site.street(x, z)?.d ?? Infinity;
    out.push(front);
  }
  return out;
}

const DEFAULT_JOINERY: Record<string, readonly Joinery[]> = { stone: ['m', 'm', 'b', 'v'], plaster: ['m', 'b', 'm', 'v'], brick: ['b', 'n', 'm', 'b'] };

/**
 * Repisa corrida: frente y cara de arriba (y la de abajo si vuela sobre la acera). Sin costados: casi no se ven y son miles.
 * `flat`: dónde van las caras de arriba y de abajo, que de lejos no se ven.
 */
function ledge(b: Builder, flat: Builder, f: Frame, u0: number, u1: number, v0: number, v1: number, d: number, color: string, under: boolean) {
  const uv = [u0 / 3, 0, u1 / 3, 0, u0 / 3, d / 3, u1 / 3, d / 3];
  panel(b, f, u0, u1, v0, v1, d, color);
  quad(flat, f.pt(u0, v1, 0), f.pt(u1, v1, 0), f.pt(u0, v1, d), f.pt(u1, v1, d), [0, 1, 0], color, uv);
  if (under) quad(flat, f.pt(u0, v0, 0), f.pt(u1, v0, 0), f.pt(u0, v0, d), f.pt(u1, v0, d), [0, -1, 0], shade(color, 0.75), uv);
}

/** Relieve menudo, que solo se dibuja de cerca (ver cityLod.ts). */
export interface Fine { trim: Builder; holes: Builder }

export class Dresser {
  constructor(private readonly site: Site, private readonly p: Paints, private readonly holes: Builder, private readonly fine: Fine, private readonly signs: ShopSigns, private readonly photos: PhotoWalls) {}
  private readonly jobs: Job[] = [];

  /**
   * Prepara un edificio; se dibuja en `finish`. `solids`: sus partes. `old`: en el casco. `ghost`: es de la zona de al lado,
   * solo está para quedarse con los negocios que le tocan.
   */
  dress(solids: readonly Solid[], ficha: Ficha, seed: number, old: boolean, ghost = false) {
    const porches = solids.filter((s) => s.y0 > s.g0 + 2 && s.y0 < s.g0 + 7);
    if (!ghost) for (const s of porches) this.porch(s, ficha, seed);
    // detrás de un soportal de verdad, el bajo son comercios
    if (porches.length) ficha = { ...ficha, ground: ficha.ground.replace(/[sC]/g, 'c') };
    const all = solids.flatMap((s) => (s.eave - s.y0 < 2.5 ? [] : this.site.faces(s)));
    const all2 = fronts(this.site, all.filter((a) => !a.hole));
    const seen = all2.filter((q) => q.street < 22);
    const score = (q: Front) => Math.min(40, q.u1 - q.u0) / (3 + q.street);
    const main = seen.reduce<Front | null>((a, b) => (!a || score(b) > score(a) ? b : a), null);
    const bay = main ? Math.min(5, Math.max(1.8, (main.u1 - main.u0) / ficha.floors[0].length)) : 3.2;
    const joinery = ficha.joinery ?? pick(DEFAULT_JOINERY[WALLS[ficha.wall].mat], seed * 3 + 1);
    // patios y traseras: solo ventanas, sin relieve
    const back = [...all2.filter((q) => q.street >= 22), ...fronts(this.site, all.filter((a) => a.hole))];
    this.jobs.push({ seen, back, main, ficha, bay, seed, old, joinery, solids, ghost });
  }

  /** Reparte los negocios entre las fachadas y lo dibuja todo. */
  finish(locales: readonly Local[]) {
    const open = this.jobs.flatMap((j) => j.seen.filter((q) => q.u1 - q.u0 >= 1.6 && q.members.some((m) => m.a.from < 1 && m.a.solid.y0 < m.a.solid.g0 + 1)).flatMap((q) => {
      const free = this.freeRun(q);
      if (!free) return [];
      const [x, , z] = q.f.pt((free[0] + free[1]) / 2, 0, 1);
      // en un cuerpo demasiado bajo no cabe el rótulo: que vaya a la fachada de al lado
      const { base, low, n } = this.plan(q, j.ficha);
      if ((n ? low : Math.min(low, 4.4)) - 0.45 - Math.max(0, groundY(x, z) - base) < 1.9) return [];
      return {
        f: q.f, u0: free[0], u1: free[1], q,
        owns: (px: number, pz: number) => j.solids.some((s) => pointInRing(px, pz, s.outer)),
        onStreet: (name: string) => this.site.onStreet(x, z, name, q.f.nx, q.f.nz),
      };
    }));
    const { byFront, lost } = assignLocales(locales, open);
    for (const [s, placed] of byFront) { s.q.shops = placed; s.q.free = [s.u0, s.u1]; }
    for (const j of this.jobs) {
      if (j.ghost) continue;
      for (const q of j.seen) this.front(q, j.ficha, q === j.main, j.bay, j.seed, j.old, j.joinery);
      for (const q of j.back) this.rear(q, j.ficha, j.seed, j.joinery);
    }
    this.jobs.length = 0;
    return { placed: this.placed, lost, full: locales.length - lost - this.placed };
  }
  /** El trozo más largo de fachada que no tapa un vecino a la altura de una persona, o null si no cabe un local. */
  private freeRun(q: Front): [number, number] | null {
    const n = Math.max(2, Math.ceil(q.u1 - q.u0)), step = (q.u1 - q.u0) / n, own = q.members[0].a.solid;
    let best: [number, number] | null = null, from = -1;
    for (let i = 0; i <= n; i++) {
      // pegado al muro, por si otro cuerpo casi en el mismo plano lo forra, y a medio metro
      const free = i < n && [0.1, 0.5].every((d) => { const [x, , z] = q.f.pt(q.u0 + step * (i + 0.5), 0, d); return !this.site.buried(x, groundY(x, z) + 1.6, z, own); });
      if (free && from < 0) from = i;
      if (!free && from >= 0) {
        if (!best || (i - from) * step > best[1] - best[0]) best = [q.u0 + from * step, q.u0 + i * step];
        from = -1;
      }
    }
    return best && best[1] - best[0] >= 1.6 ? best : null;
  }
  private placed = 0;

  /** Soportal bajo un cuerpo volado: pilares a la calle y techo. */
  porch(s: Solid, ficha: Ficha, seed: number) {
    const wall = WALLS[ficha.groundWall ?? ficha.wall], color = pick(wall.mat === 'stone' ? wall.colors : STONE, seed * 7 + 1);
    this.p.plaster.flatPoly({ r: s.outer, holes: s.holes }, s.y0, '#e9e2d2', true);
    for (const { f } of this.site.faces(s)) {
      const [x, , z] = f.pt(f.len / 2, 0, 1);
      if (f.len < 2.5 || (this.site.street(x, z)?.d ?? 99) > 22) continue;
      const n = Math.max(1, Math.round(f.len / 4.2));
      if (/[sC]/.test(ficha.ground) && f.len / n > 2.4) {
        const lows = [0, 0.5, 1].map((t) => { const [a, , c] = f.pt(f.len * t, 0, -0.3); return groundY(a, c) - f.y0; });
        const w = f.len / n - 0.75, kind = w > 2.6 ? 'segment' : 'round';
        if (Math.max(...lows) < -2.4) {
          arcadeWall(this.p.stone, f, 0, f.len, Math.min(...lows) - 0.2, 0, n, { pier: 0.75, spring: -0.25 - archRise(kind, w), kind, d0: -0.6, d1: -0.01, color, seg: 8 });
          continue;
        }
      }
      for (let i = 0; i <= n; i++) {
        const u = Math.min(f.len - 0.35, Math.max(0.35, (f.len * i) / n)), [gx, , gz] = f.pt(u, 0, -0.3);
        const v = groundY(gx, gz) - f.y0 - 0.2;
        if (v < -1.8) box(this.p.stone, f, u - 0.3, u + 0.3, v, 0, -0.62, -0.02, color, true);
      }
    }
  }

  private member(q: Front, u: number, half: number, v0: number, v1: number, base: number): { f: Frame; u: number; dv: number } | null {
    for (const m of q.members) {
      if (u < m.u0 || u >= m.u1) continue;
      const len = m.u1 - m.u0;
      if (len < half * 2 + 0.2) continue;
      const dv = base - m.a.f.y0;
      if (v1 + dv > m.a.h - 0.15 || v0 + dv < m.a.from - 0.1) continue;
      if (this.photos.covers(m.a.f, v0 + dv, v1 + dv)) continue;
      const at = Math.min(len - half - 0.1, Math.max(half + 0.1, u - m.u0));
      const [x, y, z] = m.a.f.pt(at, (v0 + v1) / 2 + dv, 0.4);
      if (!this.site.buried(x, y, z, m.a.solid)) return { f: m.a.f, u: at, dv };
    }
    return null;
  }

  /** Como `member`, pero si el tramo no llega para todo el ancho se queda con el trozo más ancho que quepa. */
  private widest(q: Front, u: number, half: number, v0: number, v1: number, base: number, min: number) {
    let best: { f: Frame; u: number; dv: number; half: number } | null = null;
    for (const m of q.members) {
      const a = Math.max(u - half, m.u0 + 0.05), b = Math.min(u + half, m.u1 - 0.05), dv = base - m.a.f.y0;
      if ((b - a) / 2 < Math.max(min, best ? best.half + 0.05 : 0) || v1 + dv > m.a.h - 0.15 || v0 + dv < m.a.from - 0.1) continue;
      if (this.photos.covers(m.a.f, v0 + dv, v1 + dv)) continue;
      const at = (a + b) / 2 - m.u0, [x, y, z] = m.a.f.pt(at, (v0 + v1) / 2 + dv, 0.4);
      if (!this.site.buried(x, y, z, m.a.solid)) best = { f: m.a.f, u: at, dv, half: (b - a) / 2 };
    }
    return best;
  }

  /** Hueco de w × h con la base en v, a `d` del muro. */
  private hole(f: Frame, u: number, w: number, v: number, h: number, d: number, tile: Tile, color = '#ffffff', to = this.holes) {
    const [a, b, c, e] = tileUV(tile), u0 = u - w / 2, u1 = u + w / 2;
    // u corre de derecha a izquierda visto desde la calle
    quad(to, f.pt(u0, v, d), f.pt(u1, v, d), f.pt(u0, v + h, d), f.pt(u1, v + h, d), [f.nx, 0, f.nz], color, [c, b, a, b, c, e, a, e]);
  }

  private plan(q: Front, ficha: Ficha) {
    const m = q.members.reduce((a, b) => (b.a.h * (b.u1 - b.u0) > a.a.h * (a.u1 - a.u0) ? b : a));
    const grounded = m.a.solid.y0 < m.a.solid.g0 + 1, n = Math.max(1, Math.round(m.a.h / FLOOR_H));
    // en cuesta, la base es la del punto más bajo del edificio: en la calle de arriba el bajo empieza en su acera
    const rise = grounded ? Math.min(...[0.05, 0.5, 0.95].map((t) => { const [x, , z] = q.f.pt(q.u0 + (q.u1 - q.u0) * t, 0, 0.5); return groundY(x, z) - m.a.f.y0; })) : 0;
    const up = rise > 0.8 && m.a.h - rise > 3 ? rise : 0;
    // los cuerpos volados empiezan ya en la primera planta
    return { base: m.a.f.y0 + up, grounded, ...(grounded ? floorPlan(m.a.h - up, m.a.solid.bd.p ?? 0, ficha.ground) : { low: 0, n, fh: m.a.h / n }) };
  }

  private rear(q: Front, ficha: Ficha, seed: number, j: Joinery) {
    const w = q.u1 - q.u0;
    if (w < 2.4) return;
    const { base, low, n, fh } = this.plan(q, ficha), bays = Math.max(1, Math.round(w / 3.6));
    for (let k = n ? 0 : 1; k <= n; k++) for (let i = 0; i < bays; i++) {
      const v = (k ? low + (k - 1) * fh : 0) + 1, m = this.member(q, q.u0 + (w * (i + 0.5)) / bays, 0.55, v, v + 1.35, base);
      if (m) this.hole(m.f, m.u, 1.1, v + m.dv, 1.35, 0.04, 'v' + (hash(seed + i * 7 + k * 31) < 0.6 ? 0 : 1) + j);
    }
  }

  private front(q: Front, ficha: Ficha, main: boolean, bay: number, seed: number, old: boolean, j: Joinery) {
    const w = q.u1 - q.u0;
    if (w < 1.6) return;
    const { base, low, n, fh, grounded } = this.plan(q, ficha);
    const wall = WALLS[ficha.wall], color = pick(wall.colors, seed * 7 + 1);
    const bays = (s: string) => (main && w / s.length > 1.3 && w / s.length < 7 ? s.length : Math.max(1, Math.round(w / bay)));
    const rnd = (i: number, k: number) => hash(seed * 1.7 + i * 13.1 + k * 57.3);
    if (grounded) this.ground(q, ficha, bays(ficha.ground), n ? low : Math.min(low, 4.4), base, seed, old, color);
    const border = ficha.surrounds ?? (wall.mat !== 'brick' && old);
    const stone = wall.mat === 'stone' ? shade(color, 1.09) : pick(STONE, seed);
    const iron = 'i' + (old && hash(seed * 5) < 0.4 ? 1 : 0), parapet = wall.mat === 'plaster' ? shade(color, 1.05) : pick(PARAPET, seed * 5 + 2);
    for (let k = 1; k <= n; k++) {
      const s = k === n && ficha.attic && n > 1 ? ficha.attic : ficha.floors[Math.min(k, ficha.floors.length) - 1];
      const nb = bays(s), sp = w / nb, v = low + (k - 1) * fh;
      const at = (i: number) => s[i % s.length], uc = (i: number) => q.u1 - sp * (i + 0.5);
      for (let i = 0; i < nb; i++) {
        const c = at(i), r = rnd(i, k), alt = r < 0.68 ? 0 : 1;
        if (c === '.') continue;
        const fit = Math.min(1, (sp * 0.82) / 1.15);
        const opening = (ow: number, v0: number, h: number, tile: Tile, frame = border) => {
          const m = this.member(q, uc(i), ow / 2, v + v0, v + v0 + h, base);
          if (!m) return null;
          const vv = v + v0 + m.dv;
          if (frame) this.hole(m.f, m.u, ow + 0.36, vv - (v0 > 0.5 ? 0.16 : 0), h + (v0 > 0.5 ? 0.36 : 0.2), 0.04, 'w', stone);
          this.hole(m.f, m.u, ow, vv, h, 0.07, tile);
          return m;
        };
        const sill = (m: { f: Frame; u: number; dv: number } | null, ow: number, v0: number) => {
          if (m && !border) ledge(this.fine.trim, this.fine.trim, m.f, m.u - ow / 2 - 0.08, m.u + ow / 2 + 0.08, v + v0 + m.dv - 0.09, v + v0 + m.dv, 0.14, shade(color, 1.12), false);
        };
        const vj = j === 'b' || j === 'm' && r < 0.5 ? 'b' : 'n';
        if (c === 'v') sill(opening(1.15 * fit, 0.95, Math.min(1.5, fh - 1.35), `v${alt}${j}`), 1.15 * fit, 0.95);
        else if (c === 'V') { const ow = Math.min(2.2, sp * 0.8); sill(opening(ow, 1, Math.min(1.35, fh - 1.4), `V${alt}${vj}`), ow, 1); }
        else if (c === 'a') opening(1.05 * fit, 0.85, Math.min(1.7, fh - 1.15), `a${j}`);
        else if (c === 'q') opening(Math.min(0.75, sp * 0.7), 1.3, 0.75, 'q');
        else if (c === 'g') { const ow = sp * 0.94; opening(ow, 0.55, fh - 0.85, `g${j}`, false); }
        else if (c === 'm') this.mirador(q, uc(i), Math.min(2.5, sp * 0.8), v, fh, base, j, k === n || (k < n && !this.sameAbove(ficha, k, n, i, 'm')), shade(color, 1.05));
        else if (c === 'b' || c === 'B') {
          const ow = 1.15 * fit, m = opening(ow, 0.1, Math.min(2.35, fh - 0.55), `b${alt}${j}`);
          if (m && c === 'b') this.balcony(m.f, m.u - ow / 2 - 0.32, m.u + ow / 2 + 0.32, v + m.dv, 0.5, stone, iron);
        } else if (c === 't' || c === 'T') opening(Math.min(2.5, sp * 0.72), 0.1, Math.min(2.2, fh - 0.5), `t${r < 0.6 ? 0 : 1}`, false);
      }
      // balcones corridos y terrazas: un solo vuelo para los vanos seguidos
      for (let i = 0; i < nb;) {
        const c = at(i);
        let e = i + 1;
        while (e < nb && at(e) === c) e++;
        if (c === 'B' || c === 't' || c === 'T') this.run(q, q.u1 - sp * e, q.u1 - sp * i, v, base, c, stone, parapet, iron, e - i, sp);
        i = e;
      }
    }
    // imposta sobre el bajo
    if (n && grounded) for (const m of q.members) {
      const dv = base - m.a.f.y0;
      if (low + dv > m.a.from && low + dv < m.a.h - 1 && !this.photos.covers(m.a.f, low + dv - 0.12, low + dv + 0.06)) ledge(this.fine.trim, this.fine.trim, m.a.f, 0, m.a.f.len, low + dv - 0.12, low + dv + 0.06, 0.1, stone, false);
    }
  }

  private sameAbove(f: Ficha, k: number, n: number, i: number, c: string) {
    const s = k + 1 === n && f.attic && n > 1 ? f.attic : f.floors[Math.min(k + 1, f.floors.length) - 1];
    return s[i % s.length] === c;
  }

  private balcony(f: Frame, u0: number, u1: number, v: number, depth: number, color: string, iron: Tile) {
    ledge(this.p.trim, this.fine.trim, f, u0, u1, v - 0.02, v + 0.1, depth, color, true);
    this.rail(f, u0, u1, v + 0.1, depth, iron);
  }
  private rail(f: Frame, u0: number, u1: number, v: number, depth: number, iron: Tile) {
    const n = Math.max(1, Math.round((u1 - u0) / 1.2)), s = (u1 - u0) / n;
    for (let i = 0; i < n; i++) this.hole(f, u0 + s * (i + 0.5), s, v, 0.95, depth - 0.04, iron);
    for (const right of [false, true]) {
      const e = f.side(right ? u1 - 0.02 : u0 + 0.02, right, 0, depth - 0.04);
      this.hole(e, e.len / 2, e.len, v, 0.95, 0, iron);
      // por dentro también se ve el costado contrario
      this.hole(f.side(right ? u1 - 0.03 : u0 + 0.03, !right, 0, depth - 0.04), e.len / 2, e.len, v, 0.95, 0, iron, undefined, this.fine.holes);
    }
  }

  private run(q: Front, u0: number, u1: number, v: number, base: number, c: string, stone: string, parapet: string, iron: Tile, bays: number, sp: number) {
    for (const m of q.members) {
      const a = Math.max(u0 + sp * 0.06, m.u0 + 0.1) - m.u0, b = Math.min(u1 - sp * 0.06, m.u1 - 0.1) - m.u0, vv = v + base - m.a.f.y0;
      if (b - a < 1 || vv < m.a.from || vv + 2.2 > m.a.h || this.photos.covers(m.a.f, vv, vv + 1)) continue;
      // en cuesta, el lado alto de la calle puede quedar demasiado cerca del vuelo
      if ([a, (a + b) / 2, b].some((u) => { const [x, y, z] = m.a.f.pt(u, vv, 0.8); return y - groundY(x, z) < 2.7; })) continue;
      const [x, y, z] = m.a.f.pt((a + b) / 2, vv + 1, 0.6);
      if (this.site.buried(x, y, z, m.a.solid)) continue;
      if (c === 'B') this.balcony(m.a.f, a, b, vv, 0.6, stone, iron);
      else if (c === 'T') this.balcony(m.a.f, a, b, vv, 1.05, parapet, 'i0');
      else {
        // cada vivienda tiene la suya: se cortan cada dos vanos
        const n = Math.max(1, Math.round(bays / 2)), w = (b - a) / n;
        for (let i = 0; i < n; i++) box(this.p.plaster, m.a.f, a + w * i + 0.08, a + w * (i + 1) - 0.08, vv - 0.1, vv + 0.98, 0, 1.05, parapet);
      }
    }
  }

  private mirador(q: Front, u: number, w: number, v: number, fh: number, base: number, j: Joinery, last: boolean, color: string) {
    const m = this.member(q, u, w / 2, v, v + fh - 0.3, base);
    if (!m) return;
    const vv = v + m.dv, d = 0.62, u0 = m.u - w / 2, u1 = m.u + w / 2, top = vv + fh - 0.12;
    box(this.p.trim, m.f, u0 - 0.06, u1 + 0.06, vv - 0.06, vv + 0.12, 0, d + 0.05, color);
    this.hole(m.f, m.u, w, vv + 0.12, top - vv - 0.12, d, 'g' + j);
    for (const right of [false, true]) {
      const e = m.f.side(right ? u1 : u0, right, 0, d);
      this.hole(e, e.len / 2, e.len, vv + 0.12, top - vv - 0.12, 0, 'g' + j);
    }
    if (last) box(this.p.trim, m.f, u0 - 0.1, u1 + 0.1, top, top + 0.16, 0, d + 0.1, color);
  }

  private ground(q: Front, ficha: Ficha, n: number, low: number, base: number, seed: number, old: boolean, color: string) {
    const w = q.u1 - q.u0;
    if (q.shops) n = Math.max(n, Math.min(Math.floor(w / 2.2), q.shops.length + (/[pP]/.test(ficha.ground) ? 1 : 0)));
    const sp = w / n, s = Array.from({ length: n }, (_, i) => ficha.ground[n > ficha.ground.length && q.shops ? Math.floor((i * ficha.ground.length) / n) : i % ficha.ground.length]);
    const slots = q.shops ? fitShops(q.shops, s.join(''), (i) => q.u1 - sp * (i + 0.5)) : [], own = new Map(slots.flatMap((t) => Array.from({ length: t.i1 - t.i0 + 1 }, (_, k) => [t.i0 + k, t] as const)));
    for (const t of slots) if (/[vg.]/.test(s[t.at])) s[t.at] = 'c'; // OSM dice que aquí hay un local
    const stone = ficha.groundWall || WALLS[ficha.wall].mat === 'stone' ? shade(color, 1.05) : pick(STONE, seed);
    for (let i = 0; i < n; i++) {
      const c = s[i % s.length], u = q.u1 - sp * (i + 0.5), r = hash(seed * 2.3 + i * 17.7);
      if (c === '.') continue;
      const [gx, , gz] = q.f.pt(u, 0, 0.5), g = Math.max(0, groundY(gx, gz) - base), room = low - 0.45 - g;
      const put = (ow: number, v0: number, h: number, tile: Tile, frame = 0) => {
        if (h < 1.2) return null;
        const m = this.member(q, u, ow / 2, g + v0, g + v0 + h - 0.15, base);
        if (!m) return null;
        if (frame) this.hole(m.f, m.u, ow + frame * 2, g + v0 + m.dv, h + frame, 0.04, 'w', stone);
        this.hole(m.f, m.u, ow, g + v0 + m.dv, h, 0.07, tile);
        return m;
      };
      const door = Math.min(room, 2.9), sz = Math.min(1, room / 3.3);
      const shop = own.get(i)?.p.l;
      if (c === 'c') {
        const ow = Math.min(4.2, sp * (shop ? 0.94 : 0.86)), tile = shop ? 'k' + shop.k + (own.get(i)!.at === i ? 1 : 0) : 'c' + Math.floor(r * 5.6), m = put(ow, 0, Math.min(room, 3.4), tile);
        if (!m && room > 1.2) {
          // fachada partida en tramos cortos: el escaparate ocupa el más ancho
          const h = Math.min(room, 3.4), t = this.widest(q, u, ow / 2, g, g + h - 0.15, base, 0.6);
          if (t) this.hole(t.f, t.u, t.half * 2, g + t.dv, h, 0.07, tile);
        }
        if (m && !shop && old && g < 0.3 && sp > 2 && r > 0.72) this.awning(m.f, m.u - ow / 2, m.u + ow / 2, g + m.dv + 2.75, pick(AWNING, seed * 3 + i));
      } else if (c === 'C') put(Math.min(2.7 * sz, sp * 0.84), 0, Math.min(room, 3.3), 'C' + (r < 0.5 ? 0 : 1));
      else if (c === 'p') put(Math.min(1.35, sp * 0.8), 0, door, 'p' + (old ? (r < 0.6 ? 0 : 1) : r < 0.5 ? 2 : 0), old ? 0.2 : 0);
      else if (c === 'P') put(Math.min(2, sp * 0.8) * sz, 0, Math.min(room, 3.1), 'P0');
      else if (c === 'v') put(Math.min(1.1, sp * 0.75), 1, Math.min(1.45, room - 1), 'r0', old ? 0.14 : 0);
      else if (c === 'g') put(Math.min(3, sp * 0.86), 0, Math.min(room, 2.6), 'g' + (r < 0.6 ? 0 : 1));
      else if (c === 's') put(sp * 0.78, 0, room, 's');
    }
    for (const t of slots) {
      // el rótulo va en lo que se ve del local; si ahí no cabe entero, en su puerta o en una mitad
      const a = q.u1 - sp * (t.i1 + 1), b = q.u1 - sp * t.i0, door = q.u1 - sp * (t.at + 1), [f0, f1] = q.free ?? [a, b];
      const u0 = Math.max(a, f0), u1 = Math.min(b, f1), mid = (u0 + u1) / 2;
      const spots: [number, number][] = [[u0, u1], [Math.max(door, f0), Math.min(door + sp, f1)], [u0, mid], [mid, u1], [a, b]];
      if (spots.some(([c, d]) => d - c >= 1.2 && this.shopSign(q, t.p.l, c, d, s[t.at], low, base, old))) this.placed++;
    }
  }

  /** Rótulo de un local entre u0 y u1, si cabe: panel sobre el escaparate o letras sueltas en el muro, y cruz de farmacia. */
  private shopSign(q: Front, l: Local, u0: number, u1: number, c: string, low: number, base: number, old: boolean) {
    const r = rotuloOf(l, old), uc = (u0 + u1) / 2;
    const g = Math.max(0, ...[0.1, 0.5, 0.9].map((t) => { const [x, , z] = q.f.pt(u0 + (u1 - u0) * t, 0, 0.5); return groundY(x, z) - base; }));
    const room = low - 0.45 - g, top = g + Math.min(room, c === 'c' ? 3.4 : c === 'C' ? 3.3 : c === 's' ? room : 2.9);
    if (room < 1.9) return false;
    const flat = r.bg !== null, h = flat ? 0.56 : 0.4, v = flat && c === 'c' ? top - h + 0.04 : Math.min(top + 0.05, low - 0.14 - h);
    // bajo un soportal o un vuelo, el rótulo baja hasta donde se vea
    for (const down of [0, 0.45, 0.9, 1.35]) {
      const m = this.widest(q, uc, (u1 - u0) / 2 - 0.06, v - down, v - down + h, base, 0.55);
      if (!m) continue;
      const { half } = m, vv = v - down + m.dv;
      if (flat) box(this.p.plain, m.f, m.u - half, m.u + half, vv, vv + h, 0, 0.12, r.bg!);
      if (r.frame && c === 'c') {
        // carpintería de bulto: jambas y dintel del color del local
        const foot = g + m.dv, head = flat ? vv : top + m.dv;
        for (const u of [m.u - half, m.u + half - 0.11]) box(this.p.plain, m.f, u, u + 0.11, foot, head, 0, 0.11, r.frame);
        box(this.p.plain, m.f, m.u - half, m.u + half, head - 0.12, head, 0, 0.11, r.frame);
        box(this.p.plain, m.f, m.u - half, m.u + half, foot, foot + 0.16, 0, 0.09, r.frame);
      }
      if (r.awning && g + 2.5 < v) this.awning(m.f, m.u - half, m.u + half, Math.min(vv - 0.44, g + m.dv + 2.75), r.awning);
      if (r.blade) {
        const at = m.u - half + 0.2, b0 = Math.max(vv + h + 0.12, g + m.dv + 3), bg = r.bg ?? '#26241f';
        box(this.p.plain, m.f, at - 0.05, at + 0.05, b0, b0 + 0.7, 0.18, 0.98, bg, true);
        for (const right of [false, true]) { const e = m.f.side(right ? at + 0.05 : at - 0.05, right, 0.18, 0.8); this.signs.add(e, 0.4, b0 + 0.35, 0.72, 0.5, 0.015, l.n, r.bg ? r : { ...r, ink: '#efe6d2' }); }
      }
      this.signs.add(m.f, m.u, vv + h / 2, half * 2 - 0.2, h * 0.86, flat ? 0.135 : 0.05, l.n, r);
      if (l.k === 'farmacia') {
        const at = m.u + half - 0.15, cv = Math.max(vv + h + 0.5, g + m.dv + 3.4);
        for (const [a, b, d0, d1] of [[-0.14, 0.14, 0.1, 1], [-0.45, 0.45, 0.41, 0.69]]) box(this.p.plain, m.f, at - 0.06, at + 0.06, cv + a, cv + b, d0, d1, '#12a14b');
      }
      return true;
    }
    return false;
  }

  /** Toldo inclinado de lona, visto por arriba y por abajo, con su faldón. */
  private awning(f: Frame, u0: number, u1: number, v: number, color: string) {
    const uv = [0, 0, 1, 0, 0, 1, 1, 1], b = this.p.plain, d = 0.75, hi = v + 0.42;
    quad(b, f.pt(u0, hi, 0.09), f.pt(u1, hi, 0.09), f.pt(u0, v, d), f.pt(u1, v, d), [f.nx * 0.45, 0.89, f.nz * 0.45], color, uv);
    quad(b, f.pt(u0, hi - 0.02, 0.09), f.pt(u1, hi - 0.02, 0.09), f.pt(u0, v - 0.02, d), f.pt(u1, v - 0.02, d), [0, -1, 0], shade(color, 0.7), uv);
    panel(b, f, u0, u1, v - 0.2, v, d, shade(color, 0.93));
  }
}
