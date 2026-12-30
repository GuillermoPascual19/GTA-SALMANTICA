import { pointInRing, ringBounds, segDist2, type Segment } from '../geometry';
import { SpatialGrid } from '../spatialGrid';
import { groundY } from '../terrain';
import type { Building, Flat, Road } from '../types';
import type { Builder } from './builder';
import { Frame } from './frame';
import type { Inks } from './kit';

/** Volumen ya preparado para dibujar: anillos orientados a la calle y alturas absolutas. */
export interface Solid {
  bd: Building;
  name: string;
  outer: Flat;
  holes: Flat[];
  /** Suelo, base del cuerpo y alero (donde arranca la cubierta), en metros absolutos. */
  g0: number;
  y0: number;
  eave: number;
  top: number;
}

/** Materiales en los que dibujan las recetas y los estilos. */
export interface Paints extends Inks {
  plaster: Builder;
  brick: Builder;
  tiles: Builder;
  roof: Builder;
}

/** Un paño exterior visible, con lo que tapan los edificios vecinos por abajo. */
export interface Face {
  f: Frame;
  solid: Solid;
  /** Altura del paño sobre su base y desde dónde se ve (por encima del vecino). */
  h: number;
  from: number;
  hole: boolean;
}

const keys = new Map<string, string>();
/** Nombre de calle sin tipo de vía, artículos, tildes ni mayúsculas. */
function streetKey(n: string) {
  let k = keys.get(n);
  if (k === undefined) keys.set(n, k = n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(calle|c\/|plaza|paseo|avenida|avda\.?|cuesta|ronda|travesia|carretera)\s+/, '').replace(/\b(de|del|la|las|los|el)\b/g, '').replace(/[^a-z0-9]/g, ''));
  return k;
}

/** Un edificio con la caja de su contorno. */
interface Footprint { s: Solid; x0: number; z0: number; x1: number; z1: number }
/** ¿Está el punto dentro del contorno exterior? Casi siempre basta con mirar la caja. */
const inFootprint = (x: number, z: number, q: Footprint) =>
  x > q.x0 - 1e-6 && x < q.x1 + 1e-6 && z > q.z0 - 1e-6 && z < q.z1 + 1e-6 && pointInRing(x, z, q.s.outer);

/** Qué rodea a cada fachada: edificios pegados y calles cercanas. Lo comparten estilos, recetas y rótulos. */
export class Site {
  private readonly grid = new SpatialGrid<Footprint>(30);
  private readonly streets = new SpatialGrid<Segment & { r: Road }>(30);
  private readonly byName = new Map<string, Solid[]>();

  constructor(readonly solids: readonly Solid[], readonly roads: readonly Road[], readonly paints: Paints) {
    for (const s of solids) {
      const b = ringBounds(s.outer);
      this.grid.add(b.x0, b.z0, b.x1, b.z1, { s, ...b });
      if (!s.name) continue;
      const l = this.byName.get(s.name);
      if (l) l.push(s);
      else this.byName.set(s.name, [s]);
    }
    for (const r of roads) {
      if (r.tu) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const s = { ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], r };
        this.streets.addSegment(s, s, 25);
      }
    }
  }

  names() { return this.byName.keys(); }
  named(re: RegExp) { return [...this.byName].filter(([n]) => re.test(n)).flatMap(([, l]) => l); }
  group(name: string) { return this.byName.get(name) ?? []; }

  /** Cota hasta la que otro edificio tapa el punto (x, z), mirando desde la cota y0 (−∞ si está libre). */
  coveredTo(x: number, z: number, self: Solid, y0: number) {
    let top = -Infinity;
    const near = this.grid.near(x, z);
    if (near) for (const q of near) {
      const { s } = q;
      if (s === self || s.y0 > y0 + 1 || s.eave <= top) continue;
      if (inFootprint(x, z, q) && !s.holes.some((h) => pointInRing(x, z, h))) top = s.eave;
    }
    return top;
  }

  /** ¿Está el punto dentro de otro volumen? (un vecino más alto o los pisos que vuelan sobre un soportal) */
  buried(x: number, y: number, z: number, self: Solid) {
    return (this.grid.near(x, z) ?? []).some((q) => q.s !== self && q.s.y0 < y && q.s.eave > y && inFootprint(x, z, q) && !q.s.holes.some((h) => pointInRing(x, z, h)));
  }

  /** Cota desde la que se ve un paño: la más baja de tres puntos a medio metro del muro. */
  visibleFrom(f: Frame, self: Solid) {
    let low = Infinity;
    for (const t of [0.15, 0.5, 0.85]) {
      const [x, y, z] = f.pt(f.len * t, 0, 0.5);
      low = Math.min(low, this.coveredTo(x, z, self, y));
      if (low === -Infinity) break;
    }
    return low;
  }

  /** Metros libres delante del centro de una fachada hasta el edificio de enfrente (30 como mucho). */
  clearance(f: Frame, own: readonly Solid[]) {
    for (let d = 1.5; d < 30; d++) {
      const [x, y, z] = f.pt(f.len / 2, 0, d);
      for (const q of this.grid.near(x, z) ?? []) if (!own.includes(q.s) && q.s.y0 < y + 3 && inFootprint(x, z, q)) return d;
    }
    return 30;
  }

  faces(s: Solid): Face[] {
    const out: Face[] = [];
    [s.outer, ...s.holes].forEach((ring, k) => {
      for (let i = 0; i < ring.length / 2; i++) {
        const f = Frame.ofEdge(ring, i, s.y0);
        if (f.len < 1) continue;
        const from = Math.max(0, this.visibleFrom(f, s) - s.y0);
        const h = s.eave - s.y0;
        if (h - from > 1.5) out.push({ f, solid: s, h, from, hole: k > 0 });
      }
    });
    return out;
  }

  /** Distancia a la calle más cercana (de las que cumplan `re`) y su punto, o null a más de 25 m. */
  street(x: number, z: number, re?: RegExp) {
    let best = 625, at: [number, number] | null = null;
    for (const s of this.streets.near(x, z) ?? []) {
      if (re && !re.test(s.r.n ?? '')) continue;
      const d = segDist2(x, z, s.ax, s.az, s.bx, s.bz);
      if (d < best) { best = d; at = [s.ax, s.az]; }
    }
    return at ? { d: Math.sqrt(best), at } : null;
  }

  /** ¿Pasa la calle `name` a menos de 22 m del punto y por delante de una fachada que mira hacia (nx, nz)? */
  onStreet(x: number, z: number, name: string, nx: number, nz: number) {
    const k = streetKey(name);
    return (this.streets.near(x, z) ?? []).some((s) => {
      if (!s.r.n || streetKey(s.r.n) !== k) return false;
      const ex = s.bx - s.ax, ez = s.bz - s.az, t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez || 1)));
      const rx = s.ax + ex * t - x, rz = s.az + ez * t - z, d = Math.hypot(rx, rz);
      return d < 22 && (d < 1.5 || rx * nx + rz * nz > d * 0.6);
    });
  }

  /**
   * Fachada compuesta de un edificio que mira hacia un punto: une los paños casi coplanarios (el Catastro los parte)
   * y elige el conjunto más largo y mejor orientado. El marco se apoya en el suelo de la calle.
   */
  facadeToward(solids: readonly Solid[], tx: number, tz: number): { f: Frame; h: number } | null {
    const faces = solids.flatMap((s) => this.faces(s)).filter((a) => {
      if (a.hole || a.from > 2 || a.h < 4 || a.solid.y0 > a.solid.g0 + 1) return false;
      const [x, , z] = a.f.pt(a.f.len / 2, 0, 0), l = Math.hypot(tx - x, tz - z) || 1;
      return ((tx - x) * a.f.nx + (tz - z) * a.f.nz) / l > 0.45;
    });
    let best: { score: number; f: Frame; h: number } | null = null;
    for (const seed of faces) {
      const { f } = seed;
      let u0 = 0, u1 = f.len, sum = 0, high = 0, d = 0;
      const near = faces.filter((o) => o.f.nx * f.nx + o.f.nz * f.nz > 0.97);
      // crece desde la semilla por paños contiguos
      for (let grew = true; grew;) {
        grew = false;
        for (const o of near) {
          const rx = o.f.ax - f.ax, rz = o.f.az - f.az;
          const off = rx * f.nx + rz * f.nz, a = rx * f.dx + rz * f.dz, b = a + o.f.len * (o.f.dx * f.dx + o.f.dz * f.dz);
          if (Math.abs(off) > 1.3 || a > u1 + 2.5 || b < u0 - 2.5 || (a >= u0 - 0.01 && b <= u1 + 0.01)) continue;
          u0 = Math.min(u0, a); u1 = Math.max(u1, b); d = Math.max(d, off);
          grew = true;
        }
      }
      for (const o of near) {
        const rx = o.f.ax - f.ax, rz = o.f.az - f.az, a = rx * f.dx + rz * f.dz;
        if (Math.abs(rx * f.nx + rz * f.nz) > 1.3 || a < u0 - 0.1 || a > u1) continue;
        sum += o.f.len; high += o.f.len * o.h;
      }
      const [mx, , mz] = f.pt((u0 + u1) / 2, 0, 0), dist = Math.hypot(tx - mx, tz - mz) || 1;
      const face = ((tx - mx) * f.nx + (tz - mz) * f.nz) / dist;
      const score = ((u1 - u0) * face) / (1 + dist / 60);
      if (best && score <= best.score) continue;
      const [ax, , az] = f.pt(u0, 0, d), [gx, , gz] = f.pt((u0 + u1) / 2, 0, d + 1.5);
      best = { score, f: new Frame(ax, az, f.dx, f.dz, groundY(gx, gz), u1 - u0), h: 0 };
      best.h = f.y0 + high / Math.max(0.1, sum) - best.f.y0;
    }
    return best;
  }

  /** Fachada principal de un edificio: el paño largo y visible que está más cerca de una calle. */
  mainFacade(solids: readonly Solid[], street?: RegExp): { f: Frame; h: number } | null {
    let best: Face | null = null, score = 0;
    for (const a of solids.flatMap((s) => this.faces(s))) {
      if (a.hole || a.from > 1 || a.f.len < 4 || a.h < 4 || a.solid.y0 > a.solid.g0 + 1) continue;
      const [x, , z] = a.f.pt(a.f.len / 2, 0, 1);
      const st = this.street(x, z, street);
      if (!st) continue;
      const v = Math.min(30, a.f.len) / (3 + st.d);
      if (v > score) { score = v; best = a; }
    }
    if (!best) return null;
    const [x, , z] = best.f.pt(best.f.len / 2, 0, 20);
    return this.facadeToward(solids, x, z);
  }
}
