import { facing, reverseFlat, signedArea, simplifyRing } from './rings';
export { signedArea, simplifyRing } from './rings';
import * as THREE from 'three';
import type { Building, City, Flat, Poly, Road } from './types';
import * as tex from './textures';
import { balconyMesh } from './balconies';
import { bridgeDecks, type Deck } from './bridges';
import { groundY, groundNormal, minGroundOnRing, hasTerrain, setWalkSurface, terrainGrid } from './terrain';

// Paleta original: piedra dorada de Villamayor, teja y asfalto cálido.
const STONE = ['#e6cc9c', '#dcbf8c', '#ecd5aa', '#d6b784', '#e1c493'];
const MODERN = ['#ece5d8', '#e2d9c9', '#d8ccb6', '#f0eadf', '#d5c5ab', '#c79a78'];
const ROOF_OLD = ['#bf7a5c', '#b26f54', '#c98663', '#a8705a'];
const ROOF_NEW = ['#a29e97', '#afaaa1', '#96928b', '#bf7a5c'];
const ROOF_TILE = new Set([...ROOF_OLD, '#bf7a5c']);
const BRICK_TINT = ['#ffffff', '#f6efe6', '#efe4d8', '#f9f4ee'];
/** Revocos pintados del casco: crema, albero, almagre suave, blanco roto. */
const PAINT_OLD = ['#efe1c2', '#e9c98f', '#e3b08c', '#f1ebde', '#ddc6a0', '#e8d3a8'];

export const CAR_ROADS = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'service', 'living_street',
]);
const PAVED_WALK = new Set(['pedestrian', 'footway', 'steps', 'living_street']);

/** Vías bajo las que se alisa el relieve: calzadas y calles peatonales (no sendas, escaleras ni puentes). */
export function smoothRoads(roads: readonly Road[]): Road[] {
  return roads.filter((r) => !r.b && !r.tu && (CAR_ROADS.has(r.k) || r.k === 'pedestrian'));
}

/**
 * Índice espacial de las calzadas para saber si un punto cae sobre una (farolas y árboles no pueden
 * quedar en mitad de la calle). `margin` se suma al semiancho de cada calzada.
 */
export class CarriagewayIndex {
  private cells = new Map<number, { ax: number; az: number; bx: number; bz: number; half: number; r: Road }[]>();
  private static CELL = 24;
  constructor(roads: readonly Road[], margin: number) {
    const C = CarriagewayIndex.CELL;
    for (const r of roads) {
      if (!CAR_ROADS.has(r.k) || r.tu) continue;
      const half = r.w / 2 + margin;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const s = { ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], half, r };
        const i0 = Math.floor((Math.min(s.ax, s.bx) - half) / C), i1 = Math.floor((Math.max(s.ax, s.bx) + half) / C);
        const j0 = Math.floor((Math.min(s.az, s.bz) - half) / C), j1 = Math.floor((Math.max(s.az, s.bz) + half) / C);
        for (let x = i0; x <= i1; x++) for (let z = j0; z <= j1; z++) {
          const k = (x + 32768) * 65536 + (z + 32768);
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(s);
        }
      }
    }
  }
  /**
   * true si (x, z) está sobre alguna calzada (con su margen). Con `except` no cuentan esa vía ni las que
   * llevan su mismo nombre (OSM trocea una calle en varias vías que se solapan en las uniones).
   */
  hits(x: number, z: number, except?: Road): boolean {
    const C = CarriagewayIndex.CELL;
    const l = this.cells.get((Math.floor(x / C) + 32768) * 65536 + (Math.floor(z / C) + 32768));
    if (!l) return false;
    for (const s of l) {
      if (except && (s.r === except || (except.n !== null && s.r.n === except.n))) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
      const px = s.ax + dx * t - x, pz = s.az + dz * t - z;
      if (px * px + pz * pz < s.half * s.half) return true;
    }
    return false;
  }
}
const MONUMENT = /catedral|iglesia|convento|clerec|palacio|universidad|colegio|torre|capilla|monasterio|casa de las conchas/i;

/** Altura de cada capa del suelo (evita parpadeos entre superficies). */
const FLAT_Y = {
  green: 0.02, water: 0.03, plaza: 0.08, sidewalk: 0.1, walkway: 0.11, curb: 0.115, road: 0.12, marking: 0.13, bridge: 0.9,
};
export const Y = { ...FLAT_Y };
/**
 * Con relieve, cada capa se trocea por su cuenta y puede desviarse unos milímetros del suelo
 * entre vértices: se separan más las capas para que no se pisen.
 */
/** Mitad del lado del suelo base: lo que queda fuera no se ve y no se construye. */
let drapeLimit = Infinity;

function setLayerGaps(terrain: boolean) {
  for (const k of Object.keys(FLAT_Y) as (keyof typeof FLAT_Y)[]) Y[k] = k === 'bridge' || !terrain ? FLAT_Y[k] : FLAT_Y[k] * 2.5;
}

/** Hash estable para variar colores sin aleatoriedad entre recargas. */
export function hash(n: number) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967295;
}
const pick = <T,>(arr: T[], seed: number) => arr[Math.floor(hash(seed) * arr.length) % arr.length];

const toV2 = (r: Flat) => {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < r.length; i += 2) out.push(new THREE.Vector2(r[i], r[i + 1]));
  return out;
};
export function centroidOf(r: Flat): [number, number] {
  let x = 0, z = 0;
  for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; }
  return [x / (r.length / 2), z / (r.length / 2)];
}

export function pointInRing(x: number, z: number, r: Flat) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}

/**
 * Acumula triángulos en arrays planos. Si worldUV > 0, las superficies horizontales
 * reciben UV en coordenadas de mundo (1 repetición = worldUV metros).
 * Con drape, al construir se trocean los triángulos grandes y se apoyan sobre el relieve
 * (la y de cada vértice pasa a ser altura sobre el suelo); los triángulos emitidos con
 * absolute = true (tableros de puente) mantienen su y tal cual.
 */
class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  abs: boolean[] = [];
  /** Mientras sea true, los triángulos nuevos no se apoyan sobre el relieve. */
  absolute = false;
  private c = new THREE.Color();
  constructor(private worldUV = 0, private drape = false) {}

  /** color: uno para todo el triángulo o uno por vértice. */
  tri(a: number[], b: number[], c: number[], n: number[], color: string | readonly string[], uvs?: number[]) {
    this.abs.push(this.absolute);
    this.pos.push(...a, ...b, ...c);
    this.nor.push(...n, ...n, ...n);
    for (let i = 0; i < 3; i++) {
      if (i === 0 || typeof color !== 'string') this.c.set(typeof color === 'string' ? color : color[i]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    if (uvs) this.uv.push(...uvs);
    else if (this.worldUV) {
      const s = this.worldUV;
      this.uv.push(a[0] / s, -a[2] / s, b[0] / s, -b[2] / s, c[0] / s, -c[2] / s);
    } else this.uv.push(0.05, 0.5, 0.05, 0.5, 0.05, 0.5);
  }

  /** Polígono horizontal (con huecos) a la altura y. */
  flatPoly(poly: Poly, y: number, color: string) {
    let outer = poly.r;
    if (outer.length < 6) return;
    if (signedArea(outer) < 0) outer = reverseFlat(outer);
    const holes = poly.holes.map((h) => (signedArea(h) > 0 ? reverseFlat(h) : h));
    const contour = toV2(outer);
    const holePts = holes.map(toV2);
    const faces = THREE.ShapeUtils.triangulateShape(contour, holePts);
    const all = contour.concat(...holePts);
    for (const [a, b, c] of faces) {
      this.tri([all[a].x, y, all[a].y], [all[c].x, y, all[c].y], [all[b].x, y, all[b].y], [0, 1, 0], color);
    }
  }

  get empty() { return this.pos.length === 0; }

  /**
   * Trocea los triángulos y los apoya sobre el suelo. Solo se trocea donde hace falta: un lado
   * se parte si mide más de MAX m y el relieve se separa más de TOL m del plano del triángulo
   * (en llano o en una cuesta uniforme basta un triángulo grande). Lo que cae fuera del suelo
   * base (el río sigue kilómetros más allá) se descarta.
   */
  private applyDrape() {
    const MAX = 5, GUARD = 24, TOL = 0.008, LIMIT = drapeLimit;
    const P: number[] = [], N: number[] = [], C: number[] = [], U: number[] = [];
    type V = { p: number[]; c: number[]; u: number[] };
    const mid = (a: V, b: V): V => ({
      p: a.p.map((v, k) => (v + b.p[k]) / 2), c: a.c.map((v, k) => (v + b.c[k]) / 2), u: a.u.map((v, k) => (v + b.u[k]) / 2),
    });
    const d2 = (a: V, b: V) => (a.p[0] - b.p[0]) ** 2 + (a.p[2] - b.p[2]) ** 2;
    const emit = (vs: V[], n: number[] | null) => {
      for (const v of vs) {
        if (n) {
          P.push(v.p[0], v.p[1], v.p[2]);
          N.push(...n);
        } else {
          P.push(v.p[0], v.p[1] + groundY(v.p[0], v.p[2]), v.p[2]);
          N.push(...groundNormal(v.p[0], v.p[2]));
        }
        C.push(...v.c);
        U.push(...v.u);
      }
    };
    /** Cuánto se separa el suelo del plano que forman los tres vértices (en los puntos medios y el centro). */
    const bend = (a: V, b: V, c: V) => {
      const ya = groundY(a.p[0], a.p[2]), yb = groundY(b.p[0], b.p[2]), yc = groundY(c.p[0], c.p[2]);
      const at = (x: number, z: number, y: number) => Math.abs(groundY(x, z) - y);
      return Math.max(
        at((a.p[0] + b.p[0]) / 2, (a.p[2] + b.p[2]) / 2, (ya + yb) / 2),
        at((b.p[0] + c.p[0]) / 2, (b.p[2] + c.p[2]) / 2, (yb + yc) / 2),
        at((c.p[0] + a.p[0]) / 2, (c.p[2] + a.p[2]) / 2, (yc + ya) / 2),
        at((a.p[0] + b.p[0] + c.p[0]) / 3, (a.p[2] + b.p[2] + c.p[2]) / 3, (ya + yb + yc) / 3),
      );
    };
    const split = (a: V, b: V, c: V, depth: number) => {
      if (
        Math.min(a.p[0], b.p[0], c.p[0]) > LIMIT || Math.max(a.p[0], b.p[0], c.p[0]) < -LIMIT ||
        Math.min(a.p[2], b.p[2], c.p[2]) > LIMIT || Math.max(a.p[2], b.p[2], c.p[2]) < -LIMIT
      ) return;
      const ab = d2(a, b), bc = d2(b, c), ca = d2(c, a);
      const m = Math.max(ab, bc, ca);
      if (m <= MAX * MAX || depth > 12 || (m <= GUARD * GUARD && bend(a, b, c) < TOL)) return emit([a, b, c], null);
      // bisección por el lado más largo
      if (m === ab) { const x = mid(a, b); split(a, x, c, depth + 1); split(x, b, c, depth + 1); }
      else if (m === bc) { const x = mid(b, c); split(a, b, x, depth + 1); split(a, x, c, depth + 1); }
      else { const x = mid(c, a); split(a, b, x, depth + 1); split(x, b, c, depth + 1); }
    };
    for (let t = 0; t < this.abs.length; t++) {
      const vs: V[] = [0, 1, 2].map((k) => {
        const i = t * 3 + k;
        return { p: this.pos.slice(i * 3, i * 3 + 3), c: this.col.slice(i * 3, i * 3 + 3), u: this.uv.slice(i * 2, i * 2 + 2) };
      });
      if (this.abs[t]) emit(vs, this.nor.slice(t * 9, t * 9 + 3));
      else split(vs[0], vs[1], vs[2], 0);
    }
    this.pos = P; this.nor = N; this.col = C; this.uv = U;
  }

  build() {
    if (this.drape && hasTerrain()) this.applyDrape();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** Cinta de ancho w a lo largo de una polilínea, con uniones en inglete limitadas. */
function ribbon(b: Builder, p: Flat, w: number, y: number, color: string, caps = true, deck?: number[]) {
  const n = p.length / 2;
  if (n < 2) return;
  b.absolute = !!deck;
  try {
    ribbonInner(b, p, w, y, color, caps, n, deck);
  } finally {
    b.absolute = false;
  }
}
function ribbonInner(b: Builder, p: Flat, w: number, y0: number, color: string, caps: boolean, n: number, deck?: number[]) {
  const half = w / 2;
  const left: number[][] = [];
  const right: number[][] = [];
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    const px = i > 0 ? p[i * 2 - 2] : x, pz = i > 0 ? p[i * 2 - 1] : z;
    const nx = i < n - 1 ? p[i * 2 + 2] : x, nz = i < n - 1 ? p[i * 2 + 3] : z;
    let d1x = x - px, d1z = z - pz, d2x = nx - x, d2z = nz - z;
    const l1 = Math.hypot(d1x, d1z) || 1, l2 = Math.hypot(d2x, d2z) || 1;
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    if (i === 0) { d1x = d2x; d1z = d2z; }
    if (i === n - 1) { d2x = d1x; d2z = d1z; }
    let tx = d1x + d2x, tz = d1z + d2z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const cos = Math.max(0.4, tx * d2x + tz * d2z);
    const ox = -tz * (half / cos), oz = tx * (half / cos);
    const y = y0 + (deck ? deck[i] : 0);
    left.push([x + ox, y, z + oz]);
    right.push([x - ox, y, z - oz]);
  }
  for (let i = 0; i < n - 1; i++) {
    b.tri(left[i], left[i + 1], right[i], [0, 1, 0], color);
    b.tri(right[i], left[i + 1], right[i + 1], [0, 1, 0], color);
  }
  if (!caps) return;
  // remate octogonal en cada extremo para tapar huecos en los cruces
  for (const i of [0, n - 1]) {
    const x = p[i * 2], z = p[i * 2 + 1];
    const y = y0 + (deck ? deck[i] : 0);
    const pts: number[][] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      pts.push([x + Math.cos(a) * half, y, z + Math.sin(a) * half]);
    }
    for (let k = 1; k < 7; k++) b.tri(pts[0], pts[k + 1], pts[k], [0, 1, 0], color);
  }
}

/** Marca discontinua (o continua si gap = 0) desplazada `off` metros a la derecha del eje. */
function lineMark(
  b: Builder, p: Flat, y0: number, off: number, dash: number, gap: number, w = 0.15, color = '#efe9da', deck?: number[],
  skip?: (x: number, z: number) => boolean,
) {
  b.absolute = !!deck;
  let carry = 0;
  for (let i = 0; i < p.length - 2; i += 2) {
    const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.01) continue;
    const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
    const rx = -dz, rz = dx; // derecha
    const ya = y0 + (deck ? deck[i / 2] : 0), yb = y0 + (deck ? deck[i / 2 + 1] : 0);
    const cx = rx * off, cz = rz * off;
    const ox = rx * w, oz = rz * w;
    // la línea continua se trocea en tramos de 1 m cuando hay que cortarla en los cruces
    const step = gap > 0 ? dash + gap : skip ? 1 : len;
    for (let t = gap > 0 ? carry : 0; t < len; t += step) {
      const t1 = gap > 0 ? Math.min(len, t + dash) : Math.min(len, t + step);
      const ax = x0 + dx * t + cx, az = z0 + dz * t + cz, bx = x0 + dx * t1 + cx, bz = z0 + dz * t1 + cz;
      if (skip && (skip(ax, az) || skip(bx, bz))) continue;
      const y = ya + ((yb - ya) * t) / len, y1 = ya + ((yb - ya) * t1) / len;
      b.tri([ax + ox, y, az + oz], [bx + ox, y1, bz + oz], [ax - ox, y, az - oz], [0, 1, 0], color);
      b.tri([ax - ox, y, az - oz], [bx + ox, y1, bz + oz], [bx - ox, y1, bz - oz], [0, 1, 0], color);
    }
    if (gap > 0) carry = (((carry - len) % step) + step) % step;
  }
  b.absolute = false;
}

export interface WallSeg { ax: number; az: number; bx: number; bz: number }

export interface CityMeshes {
  group: THREE.Group;
  walls: WallSeg[];
  stats: { roads: number; buildings: number; triangles: number; trees: number; lamps: number };
}

export function buildCity(city: City, atlases: NonNullable<tex.FacadeAtlas>[] = []): CityMeshes {
  setLayerGaps(hasTerrain());
  // dónde pisan coches y peatones: suelo, o tablero en los puentes
  const decks = bridgeDecks(city.roads, Y.bridge, hasTerrain());
  setWalkSurface([...decks].map(([r, d]) => ({ p: d.p, w: r.w, deck: d.deck })), Y.road - FLAT_Y.road);
  const group = new THREE.Group();
  const half = city.meta.halfSize;
  drapeLimit = half * 1.5;

  // ---- suelo base: tierra y césped seco ----
  const grassTex = tex.grass();
  // Con relieve, un vértice en cada nodo de la rejilla del MDT: con celdas más grandes los triángulos del
  // suelo cortaban las cuestas en cuerda y el césped asomaba por calzadas y aceras.
  const tg = terrainGrid();
  const cells = tg ? Math.ceil((half * 3) / tg.step / 2) * 2 : 1;
  const groundGeo = new THREE.PlaneGeometry(tg ? cells * tg.step : half * 3, tg ? cells * tg.step : half * 3, cells, cells);
  groundGeo.rotateX(-Math.PI / 2);
  if (tg) {
    // alineada con los nodos de la rejilla (el centro del plano cae en un nodo)
    const ox = tg.x0 + Math.round(-tg.x0 / tg.step) * tg.step, oz = tg.z0 + Math.round(-tg.z0 / tg.step) * tg.step;
    groundGeo.translate(ox, 0, oz);
  }
  if (tg) {
    const gp = groundGeo.getAttribute('position') as THREE.BufferAttribute;
    // un poco por debajo para que césped y calles no parpadeen con él
    for (let i = 0; i < gp.count; i++) gp.setY(i, groundY(gp.getX(i), gp.getZ(i)) - 0.05);
    groundGeo.computeVertexNormals();
  }
  const gUV = groundGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < gUV.count; i++) gUV.setXY(i, (gUV.getX(i) * (half * 3)) / 10, (gUV.getY(i) * (half * 3)) / 10);
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ color: '#c2b38f', map: grassTex }));
  ground.receiveShadow = true;
  ground.name = 'ground';
  group.add(ground);

  // ---- superficies: cada una con su textura ----
  const green = new Builder(6, true);
  const plain = new Builder(0, true); // agua, marcas viales
  const cobble = new Builder(2.4, true);
  const side = new Builder(2, true);
  const asphalt = new Builder(8, true);
  const curb = new Builder(0, true);

  for (const g of city.green) green.flatPoly(g, Y.green, g.k === 'forest' || g.k === 'wood' ? '#7f9a5c' : g.k === 'pitch' ? '#9fbf7a' : '#a6bf78');
  for (const w of city.water) plain.flatPoly(w, Y.water, '#3f6f7a');
  if (city.water.length === 0) for (const r of city.rivers) ribbon(plain, r.p, 60, Y.water, '#3f6f7a');
  for (const p of city.plazas) cobble.flatPoly(p, Y.plaza, '#ffffff');

  const sorted = [...city.roads].filter((r) => !r.tu).sort((a, b) => order(a) - order(b));
  // calzadas de coches menos los vados (service): ahí se cortan las marcas viales
  const junctions = new CarriagewayIndex(city.roads.filter((r) => r.k !== 'service' && !r.b), 0.3);
  for (const r of sorted) {
    // los puentes no siguen el cauce: van a la altura de su tablero (ya incluye la rampa de acceso)
    const bd = r.b ? decks.get(r) : undefined;
    const p = bd ? bd.p : r.p, deck = bd?.deck;
    if (CAR_ROADS.has(r.k) && r.k !== 'living_street') {
      if (r.k !== 'service') ribbon(side, p, r.w + 6, Y.sidewalk, '#ffffff', true, deck);
      ribbon(curb, p, r.w + 0.5, Y.curb, '#d9d4c9', true, deck);
      ribbon(asphalt, p, r.w, Y.road, r.k === 'service' ? '#9a9894' : '#7d7c7a', true, deck);
      if (r.k !== 'service' && r.w >= 6.5) {
        // las marcas se interrumpen donde la calzada se cruza con otra
        const skip = (x: number, z: number) => junctions.hits(x, z, r);
        if (!r.o) lineMark(plain, p, Y.marking, 0, 3, 6, 0.15, '#efe9da', deck, skip);
        const edge = r.w / 2 - 0.4;
        lineMark(plain, p, Y.marking, edge, 1, 0, 0.08, '#efe9da', deck, skip);
        lineMark(plain, p, Y.marking, -edge, 1, 0, 0.08, '#efe9da', deck, skip);
      }
    } else if (PAVED_WALK.has(r.k)) {
      ribbon(cobble, p, r.w, Y.walkway, r.k === 'steps' ? '#d8d0c2' : '#ffffff', true, deck);
    } else {
      ribbon(plain, p, r.w, Y.walkway, r.k === 'cycleway' ? '#8c5a52' : '#b49c74', true, deck);
    }
  }
  crosswalks(plain, city.roads);
  // Rejillas enrasadas del aparcamiento. Sin volumen ni muros de colisión.
  for (const [x, z] of city.vents ?? []) {
    const axis = [x - 0.62, z - 0.19, x + 0.62, z + 0.19];
    ribbon(plain, axis, 0.82, Y.marking, '#555452', false);
    for (let i = -4; i <= 4; i++) {
      const u = x + i * 0.13, v = z + i * 0.04;
      ribbon(plain, [u - 0.1, v + 0.32, u + 0.1, v - 0.32], 0.07, Y.marking + 0.006, '#262625', false);
    }
  }

  const add = (b: Builder, mat: THREE.Material, name: string) => {
    if (b.empty) return;
    const m = new THREE.Mesh(b.build(), mat);
    m.receiveShadow = true;
    m.name = name;
    group.add(m);
  };
  add(green, new THREE.MeshLambertMaterial({ vertexColors: true, map: grassTex }), 'green');
  add(plain, new THREE.MeshLambertMaterial({ vertexColors: true }), 'plain');
  add(cobble, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.cobble() }), 'cobble');
  add(side, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.sidewalk() }), 'sidewalk');
  add(curb, new THREE.MeshLambertMaterial({ vertexColors: true }), 'curb');
  add(asphalt, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.asphalt() }), 'asphalt');

  // ---- puentes: pretiles de piedra ----
  const rail = new Builder();
  for (const [r, d] of decks) parapets(rail, r, d);
  if (!rail.empty) {
    const m = new THREE.Mesh(rail.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }

  // ---- edificios ----
  // Una malla por material (fachada, paño ciego, tejado): pocas llamadas de dibujo
  // aunque haya miles de edificios. El color de cada edificio va por vértice.
  const pages = atlases.map(atlas => ({ atlas, builder: new Builder() }));
  // Fachadas fotográficas: extrude las busca por posición en cada tramo de muro (ver photoFor).
  const placements = new Map<tex.BakedFace, number>();
  photoWalls = pages.length ? { ...indexPhotos(pages), placements } : null;
  const facades: Record<tex.FacadeKind, Builder> = {
    oldBalcony: new Builder(), oldWindow: new Builder(), oldPlaster: new Builder(), plaster: new Builder(), brick: new Builder(),
  };
  const ground0 = new Builder();
  const arcadeB = new Builder();
  const ashlarB = new Builder();
  const plasterB = new Builder();
  const tiles = new Builder(2);
  const flatRoofs = new Builder(4);
  const walls: WallSeg[] = [];
  // soportales: fachadas que dan a la Plaza Mayor
  const mayor = city.plazas.filter((p) => p.n && /^plaza mayor$/i.test(p.n)).map((p) => p.r);
  const onMayor = (x: number, z: number) => mayor.some((r) => distToRing(x, z, r) < 6);
  city.buildings.forEach((bd, idx) => {
    // Las partes de un mismo edificio del Catastro comparten aspecto
    const i = bd.g ?? idx;
    if (bd.r.length < 6) return;
    const [cx, cz] = centroidOf(bd.r);
    const old = Math.hypot(cx, cz) < 650;
    // Las partes de OSM de la Plaza Mayor (sin nombre ni tipo) son viviendas con balcones, no
    // un monumento de paños ciegos: soportales abajo, balcones encima y antepecho con pináculos.
    const mayorFront = mayor.length > 0 && ringTouches(bd.r, onMayor);
    const monument = isMonument(bd) && !(mayorFront && bd.part === 1 && !bd.n && !bd.t);
    const stoneBuilt = old || monument;
    // casco: sillería o revoco pintado con huecos tradicionales; ensanche: revoco o ladrillo visto
    const k = hash(i * 11 + 3);
    const kind: tex.FacadeKind = monument || mayorFront ? 'oldBalcony'
      : old ? k < 0.38 ? 'oldBalcony' : k < 0.62 ? 'oldWindow' : 'oldPlaster'
      : k < 0.7 ? 'plaster' : 'brick';
    const osmColor = validColor(bd.c);
    const palette = kind === 'brick' ? BRICK_TINT : kind === 'oldPlaster' ? PAINT_OLD : stoneBuilt ? STONE : MODERN;
    const wallColor = osmColor ?? pick(palette, i * 7 + 1);
    const cell = Math.floor(hash(i * 17 + 9) * 4);
    const roofColor = monument ? pick(STONE, i * 3 + 2) : pick(old ? ROOF_OLD : ROOF_NEW, i * 13 + 5);
    const blind = (stoneBuilt && kind !== 'oldPlaster') || kind === 'brick' ? ashlarB : plasterB;
    const top = Math.max(bd.h, bd.m + 1);
    // En cuesta, el edificio arranca en el punto más bajo de su huella: nunca flota
    const g0 = minGroundOnRing(bd.r);
    const yTop = g0 + top;
    const tall = top - bd.m >= 6;
    const shops = !monument && bd.m < 1 && top >= 6;
    const arcade = shops && mayor.length > 0 && old ? { b: arcadeB, test: onMayor } : undefined;
    // Anillos orientados hacia la calle: el exterior en sentido positivo y los patios al
    // revés, para que las fachadas de los patios (y de la Plaza Mayor) miren hacia dentro.
    const outer = facing(simplifyRing(bd.r, 0.25), false);
    const holes = bd.holes.map((h) => facing(simplifyRing(h, 0.25), true));
    // oscurecimiento en la base de cada tramo de muro (ver extrude): más en el casco, de calles estrechas
    const base = bd.m < 1 ? (old ? 0.7 : 0.78) : 0.9;
    const upper = shops ? 0.86 : base;
    for (const ring of [outer, ...holes]) {
      if (monument || top - bd.m < 2.5) extrude(blind, blind, ring, g0 + bd.m, yTop, wallColor, 'plain', undefined, monument ? 0.8 : base);
      else if (shops) {
        extrude(ground0, blind, ring, g0, g0 + 3.6, wallColor, 'shop', arcade, base, cell);
        extrude(facades[kind], blind, ring, g0 + 3.6, yTop, wallColor, 'windows', undefined, upper, cell);
      } else extrude(facades[kind], blind, ring, g0 + bd.m, yTop, wallColor, 'windows', undefined, base, cell);
      if (bd.m < 2) collectWalls(walls, ring);
    }
    // Relieve de fachada: cornisa (o alero) bajo el tejado e imposta sobre la planta baja.
    // El tejado se extiende hasta el borde de la cornisa y hace de cara superior.
    let roofRing = outer;
    let roofHoles = holes;
    if (tall) {
      const trim = stoneBuilt ? shade(wallColor, 1.06) : shade(wallColor, 0.97);
      const depth = monument ? 0.5 : stoneBuilt ? 0.4 : 0.25;
      const h = monument ? 0.7 : stoneBuilt ? 0.5 : 0.3;
      roofRing = outsetRing(outer, depth);
      cornice(blind, outer, roofRing, yTop, h, trim);
      // patios grandes (no los patinillos de luces) también llevan cornisa
      roofHoles = holes.map((r) => {
        if (Math.abs(signedArea(r)) < 150) return r;
        const o = outsetRing(r, depth);
        cornice(blind, r, o, yTop, h, trim);
        return o;
      });
      if (shops && stoneBuilt) for (const r of [outer, ...holes]) cornice(blind, r, outsetRing(r, 0.15), g0 + 3.6 + 0.2, 0.2, trim, true);
    }
    if (monument && top - bd.m >= 10) monumentDetails(blind, flatRoofs, bd, outer, g0, yTop, wallColor, i);
    else if (mayorFront && old) {
      // la Plaza Mayor remata con antepecho y pináculos
      for (const r of [outer, ...holes]) if (ringTouches(r, onMayor)) parapet(blind, r, yTop, 1.1, shade(wallColor, 1.06), 6);
    }
    // teja árabe a cuatro aguas en los tejados de teja; azotea en los grises y en los monumentos
    const roofPoly = { r: roofRing, holes: roofHoles };
    if (!monument && ROOF_TILE.has(roofColor)) {
      if (!hipRoof(tiles, roofRing, roofHoles, yTop, roofColor)) tiles.flatPoly(roofPoly, yTop, roofColor);
    } else {
      flatRoofs.flatPoly(roofPoly, yTop, roofColor);
      if (!monument && tall && !mayorFront) roofTop(blind, flatRoofs, outer, holes, yTop, wallColor, i);
    }
  });
  const mk = (b: Builder, map: THREE.Texture, normalMap: THREE.Texture | null = null) => {
    if (b.empty) return;
    const m = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true, map, normalMap }));
    m.castShadow = m.receiveShadow = true;
    m.name = 'buildings';
    group.add(m);
  };
  photoWalls = null;
  const balconies = balconyMesh(placements);
  if (balconies) group.add(balconies);
  for (const k of Object.keys(facades) as tex.FacadeKind[]) mk(facades[k], tex.facade(k));
  for (const { atlas, builder } of pages) mk(builder, atlas.map, atlas.normalMap);
  mk(ground0, tex.shopfront());
  mk(arcadeB, tex.arcade());
  mk(ashlarB, tex.ashlar());
  mk(plasterB, tex.plaster());
  mk(tiles, tex.roofTiles());
  mk(flatRoofs, tex.flatRoof());

  // ---- árboles y farolas ----
  const trees = plantTrees(city, new CarriagewayIndex(city.roads, 1.5));
  group.add(trees.mesh);
  const lamps = streetLamps(city, insideBuilding(city.buildings));
  group.add(lamps.mesh);

  let triangles = 0;
  group.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) triangles += (o.geometry.getAttribute('position').count / 3) * o.count;
    else if (o instanceof THREE.Mesh) triangles += (o.geometry.getAttribute('position').count / 3) | 0;
  });
  return {
    group, walls,
    stats: { roads: city.roads.length, buildings: city.buildings.length, triangles: Math.round(triangles), trees: trees.count, lamps: lamps.count },
  };
}

function validColor(c: string | null | undefined) {
  if (!c) return null;
  if (/^#?[0-9a-f]{6}$/i.test(c) || /^#?[0-9a-f]{3}$/i.test(c)) return c.startsWith('#') ? c : '#' + c;
  return null;
}
function isMonument(b: Building) {
  return b.part === 1 || /^(cathedral|church|chapel|monastery|convent|castle|tower)$/.test(b.t ?? '') || (b.n != null && MONUMENT.test(b.n));
}

function order(r: Road) {
  const o: Record<string, number> = {
    path: 0, track: 0, bridleway: 0, footway: 1, steps: 1, cycleway: 1, service: 2, pedestrian: 3,
    living_street: 4, unclassified: 5, residential: 5, tertiary: 6, secondary: 7, primary: 8, trunk: 9, motorway: 10,
  };
  return (o[r.k] ?? 5) + (r.b ? 20 : 0);
}

/** Fachadas fotográficas activas mientras buildCity levanta los edificios. */
// El punto medio de un muro compatible cae dentro de la caja de la foto
// ampliada por la tolerancia de photoFor. Evita recorrer la avenida por cada pared.
const cellOf = (n: number) => Math.floor(n / 64);
function indexPhotos(pages: { atlas: NonNullable<tex.FacadeAtlas>; builder: Builder }[]) {
  const cells = new Map<string, tex.BakedFace[]>();
  const builders = new Map<tex.BakedFace, Builder>();
  for (const { atlas, builder } of pages) for (const face of atlas.faces) {
    const [x, z] = face.a, [u, v] = face.b;
    if (Math.hypot(x-u, z-v) > 256 || Math.max(Math.abs(x), Math.abs(z)) > 1e6) continue;
    builders.set(face, builder);
    for (let i = cellOf(Math.min(x,u)-2); i <= cellOf(Math.max(x,u)+2); i++) {
      for (let j = cellOf(Math.min(z,v)-2); j <= cellOf(Math.max(z,v)+2); j++) {
        const key = i + ',' + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key)!.push(face);
      }
    }
  }
  return { cells, builders };
}
let photoWalls: (ReturnType<typeof indexPhotos> & { placements: Map<tex.BakedFace, number> }) | null = null;

/**
 * Busca la foto que cubre el tramo de muro A→B. Las fotos se colocan por posición (a = extremo
 * izquierdo visto desde la calle, b = derecho), no por índice de edificio: así una foto abarca
 * varias partes de un monumento y sobrevive a que se regeneren los datos.
 * El tramo encaja si sus dos extremos están a menos de `tol` m de la recta a-b, dentro de ella,
 * y el muro mira hacia el mismo lado (A→B va de derecha a izquierda vista desde la calle).
 * Devuelve la posición de A y B a lo largo de la foto (0-1) y la cota de su suelo.
 */
export function photoFor(faces: readonly tex.BakedFace[], ax: number, az: number, bx: number, bz: number, tol = 1) {
  // Los retranqueos de una misma finca pueden distar menos de un metro.
  if (tol > 0.05 && faces.length > 1) {
    const exact = matchPhoto(faces, ax, az, bx, bz, 0.05);
    if (exact) return exact;
  }
  return matchPhoto(faces, ax, az, bx, bz, tol);
}

function matchPhoto(faces: readonly tex.BakedFace[], ax: number, az: number, bx: number, bz: number, tol: number) {
  const len = Math.hypot(bx - ax, bz - az);
  for (const face of faces) {
    const [px, pz] = face.a, [qx, qz] = face.b;
    const w = Math.hypot(qx - px, qz - pz);
    if (w < 0.5) continue;
    const dx = (qx - px) / w, dz = (qz - pz) / w;
    if (((bx - ax) * dx + (bz - az) * dz) / len > -0.95) continue;
    const along = (x: number, z: number) => ((x - px) * dx + (z - pz) * dz) / w;
    const off = (x: number, z: number) => Math.abs((x - px) * dz - (z - pz) * dx);
    const ta = along(ax, az), tb = along(bx, bz);
    const slack = tol / w;
    if (off(ax, az) > tol || off(bx, bz) > tol || Math.min(ta, tb) < -slack || Math.max(ta, tb) > 1 + slack) continue;
    const clamp = (t: number) => Math.min(1, Math.max(0, t));
    return { face, ta: clamp(ta), tb: clamp(tb), base: groundY((px + qx) / 2, (pz + qz) / 2) + face.base };
  }
  return null;
}

/**
 * Paredes de un anillo. Con ventanas: UV por plantas y vanos enteros (no se cortan ventanas).
 * Paños ciegos (monumentos, esquinas y chaflanes cortos) van a `blind` con UV en metros
 * (1 repetición = 3 m), continuas al doblar la esquina y alineadas en altura.
 *
 * El color se oscurece hacia abajo (`dark` en la base, 1 arriba): en una calle estrecha las
 * plantas bajas reciben menos cielo y acumulan la suciedad del tráfico. Es oclusión
 * ambiental "horneada" en el color de vértice, sin coste en la GPU.
 * `cell` desplaza el mosaico de fachada (0-3) para que edificios vecinos no casen igual.
 */
function extrude(
  b: Builder, blind: Builder, ring: Flat, y0: number, y1: number, color: string, style: 'windows' | 'shop' | 'plain',
  arcade?: { b: Builder; test: (x: number, z: number) => boolean }, dark = 1, cell = 0,
) {
  const r = ring; // ya orientado con facing()
  const n = r.length / 2;
  let u = 0;
  const cellH = style === 'shop' ? 3.6 : 3.3;
  // fachadas: FACADE_CELLS plantas por textura; planta baja: un local por vano, 2 por textura
  const perV = style === 'windows' ? tex.FACADE_CELLS : 1;
  const v0 = style === 'windows' ? (cell >> 1) / perV : 0;
  const v1 = v0 + (y1 - y0) / cellH / perV;
  const S = 3;
  const lo = dark === 1 ? color : shade(color, dark);
  const cA = [lo, color, lo], cB = [lo, color, color];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = r[i * 2], az = r[i * 2 + 1], bx = r[j * 2], bz = r[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const candidates = photoWalls?.cells.get(cellOf((ax+bx)/2) + ',' + cellOf((az+bz)/2));
    const photo = candidates && photoFor(candidates, ax, az, bx, bz);
    if (photo && photoWalls && photo.base < y1 && photo.base + photo.face.height > y0) {
      // La foto cubre de su suelo a su altura; lo que sobre por encima o por debajo, paño ciego.
      const { face, ta, tb, base } = photo;
      if (face.balconies) photoWalls.placements.set(face, base);
      const lo = Math.max(y0, base), hi = Math.min(y1, base + face.height);
      const [u0, v0p, u1, v1p] = face.uv;
      const uA = u0 + ta * (u1 - u0), uB = u0 + tb * (u1 - u0);
      const v = (y: number) => v0p + ((y - base) / face.height) * (v1p - v0p);
      const white = '#fff';
      if (hi > lo) {
        const baked = photoWalls.builders.get(face)!;
        baked.tri([ax, lo, az], [ax, hi, az], [bx, lo, bz], [nx, 0, nz], white, [uA, v(lo), uA, v(hi), uB, v(lo)]);
        baked.tri([bx, lo, bz], [ax, hi, az], [bx, hi, bz], [nx, 0, nz], white, [uB, v(lo), uA, v(hi), uB, v(hi)]);
      }
      const ua = u / S, ub = (u + len) / S;
      for (const [s0, s1] of [[y0, Math.min(y1, lo)], [Math.max(y0, hi), y1]]) {
        if (s1 - s0 < 0.05) continue;
        blind.tri([ax, s0, az], [ax, s1, az], [bx, s0, bz], [nx, 0, nz], cA, [ua, s0 / S, ua, s1 / S, ub, s0 / S]);
        blind.tri([bx, s0, bz], [ax, s1, az], [bx, s1, bz], [nx, 0, nz], cB, [ub, s0 / S, ua, s1 / S, ub, s1 / S]);
      }
    } else if (style === 'plain' || len < 2.5) {
      const ua = u / S, ub = (u + len) / S, va = y0 / S, vb = y1 / S;
      blind.tri([ax, y0, az], [ax, y1, az], [bx, y0, bz], [nx, 0, nz], cA, [ua, va, ua, vb, ub, va]);
      blind.tri([bx, y0, bz], [ax, y1, az], [bx, y1, bz], [nx, 0, nz], cB, [ub, va, ua, vb, ub, vb]);
    } else {
      const onArcade = arcade && arcade.test((ax + bx) / 2, (az + bz) / 2);
      const t = onArcade ? arcade.b : b;
      // u en texturas: vanos enteros de 4 m; el soportal tiene un arco por textura, el resto dos
      const per = onArcade ? 1 : 2;
      const ua = (i + (cell & 1)) % 2 / per;
      const ub = ua + Math.max(1, Math.round(len / 4)) / per;
      t.tri([ax, y0, az], [ax, y1, az], [bx, y0, bz], [nx, 0, nz], cA, [ua, v0, ua, v1, ub, v0]);
      t.tri([bx, y0, bz], [ax, y1, az], [bx, y1, bz], [nx, 0, nz], cB, [ub, v0, ua, v1, ub, v1]);
    }
    u += len;
  }
}

/** Aclara (k > 1) u oscurece (k < 1) un color. */
function shade(color: string, k: number) {
  const c = new THREE.Color(color);
  c.r = Math.min(1, c.r * k); c.g = Math.min(1, c.g * k); c.b = Math.min(1, c.b * k);
  return '#' + c.getHexString();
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

function ringTouches(r: Flat, test: (x: number, z: number) => boolean) {
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (test((r[i] + r[j]) / 2, (r[i + 1] + r[j + 1]) / 2)) return true;
  return false;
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

/**
 * Cuadrilátero con la cara hacia n, sea cual sea el orden de los vértices.
 * color: uno para todo o uno por vértice (p0..p3).
 */
function quad(b: Builder, p0: number[], p1: number[], p2: number[], p3: number[], n: number[], color: string | readonly string[], uv: number[]) {
  const c = typeof color === 'string' ? [color, color, color, color] : color;
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
  const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
  const [u0, w0, u1, w1, u2, w2, u3, w3] = uv;
  if (dot >= 0) {
    b.tri(p0, p1, p2, n, [c[0], c[1], c[2]], [u0, w0, u1, w1, u2, w2]);
    b.tri(p2, p1, p3, n, [c[2], c[1], c[3]], [u2, w2, u1, w1, u3, w3]);
  } else {
    b.tri(p0, p2, p1, n, [c[0], c[2], c[1]], [u0, w0, u2, w2, u1, w1]);
    b.tri(p2, p3, p1, n, [c[2], c[3], c[1]], [u2, w2, u3, w3, u1, w1]);
  }
}

/**
 * Cornisa: banda que vuela desde la fachada (inner) hasta outer, de altura h bajo y.
 * Frente y cara inferior; la superior la pone el tejado (o se omite en impostas).
 */
function cornice(b: Builder, inner: Flat, outer: Flat, y: number, h: number, color: string, open = false) {
  const n = inner.length / 2;
  const S = 3;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = outer[i * 2], az = outer[i * 2 + 1], bx = outer[j * 2], bz = outer[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const ua = u / S, ub = (u + len) / S;
    quad(b, [ax, y - h, az], [bx, y - h, bz], [ax, y, az], [bx, y, bz], [nx, 0, nz], color, [ua, 0, ub, 0, ua, h / S, ub, h / S]);
    const ix = inner[i * 2], iz = inner[i * 2 + 1], jx = inner[j * 2], jz = inner[j * 2 + 1];
    quad(b, [ix, y - h, iz], [jx, y - h, jz], [ax, y - h, az], [bx, y - h, bz], [0, -1, 0], shade(color, 0.8), [ua, 0, ub, 0, ua, 0.1, ub, 0.1]);
    if (open) quad(b, [ix, y, iz], [jx, y, jz], [ax, y, az], [bx, y, bz], [0, 1, 0], color, [ua, 0, ub, 0, ua, 0.1, ub, 0.1]);
    u += len;
  }
}

/** Pirámide de base cuadrada (pináculo) centrada en (x, z). */
function pinnacle(b: Builder, x: number, y: number, z: number, w: number, h: number, color: string) {
  const c = [[x - w, z - w], [x + w, z - w], [x + w, z + w], [x - w, z + w]];
  const apex = [x, y + h, z];
  for (let k = 0; k < 4; k++) {
    const [ax, az] = c[k], [bx, bz] = c[(k + 1) % 4];
    const mx = (ax + bx) / 2 - x, mz = (az + bz) / 2 - z, ml = Math.hypot(mx, mz) || 1;
    const nrm = [(mx / ml) * 0.9, 0.45, (mz / ml) * 0.9];
    const p0 = [ax, y, az], p1 = [bx, y, bz];
    const cx = (p1[1] - p0[1]) * (apex[2] - p0[2]) - (p1[2] - p0[2]) * (apex[1] - p0[1]);
    const cz = (p1[0] - p0[0]) * (apex[1] - p0[1]) - (p1[1] - p0[1]) * (apex[0] - p0[0]);
    if (cx * nrm[0] + cz * nrm[2] >= 0) b.tri(p0, p1, apex, nrm, color, [0, 0, 0.3, 0, 0.15, 0.6]);
    else b.tri(p0, apex, p1, nrm, color, [0, 0, 0.15, 0.6, 0.3, 0]);
  }
}

/** Muro bajo de espesor 0,3 m sobre un anillo: cara exterior, interior y albardilla. */
function lowWall(b: Builder, ring: Flat, y: number, h: number, color: string) {
  extrude(b, b, ring, y, y + h, color, 'plain');
  const inner = outsetRing(ring, -0.3);
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ix = inner[i * 2], iz = inner[i * 2 + 1], jx = inner[j * 2], jz = inner[j * 2 + 1];
    const len = Math.hypot(jx - ix, jz - iz);
    if (len < 0.05) continue;
    const nx = -(jz - iz) / len, nz = (jx - ix) / len; // hacia dentro
    const ul = len / 3;
    quad(b, [ix, y, iz], [jx, y, jz], [ix, y + h, iz], [jx, y + h, jz], [nx, 0, nz], shade(color, 0.85), [0, 0, ul, 0, 0, h / 3, ul, h / 3]);
    quad(b, [ring[i * 2], y + h, ring[i * 2 + 1]], [ring[j * 2], y + h, ring[j * 2 + 1]], [ix, y + h, iz], [jx, y + h, jz], [0, 1, 0], color, [0, 0, ul, 0, 0, 0.1, ul, 0.1]);
  }
}

/** Antepecho de piedra (caras exterior e interior) con pináculos cada `every` metros. */
function parapet(b: Builder, ring: Flat, y: number, h: number, color: string, every: number) {
  lowWall(b, ring, y, h, color);
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1.5) continue;
    pinnacle(b, ax, y + h, az, 0.3, 1.6, color);
    const k = Math.floor(len / every);
    for (let t = 1; t < k; t++) pinnacle(b, ax + ((bx - ax) * t) / k, y + h, az + ((bz - az) * t) / k, 0.22, 1.1, color);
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
function hipRoof(b: Builder, ring: Flat, holes: Flat[], y: number, color: string) {
  let area = Math.abs(signedArea(ring)), per = ringLength(ring);
  for (const h of holes) { area -= Math.abs(signedArea(h)); per += ringLength(h); }
  if (area < 12 || per <= 0) return false;
  let d = Math.min(5, (0.85 * area) / per);
  if (d < 0.8) return false;
  const all = [ring, ...holes];
  let inset = all.map((r) => outsetRing(r, -d));
  if (!insetOk(ring, holes, inset)) {
    d *= 0.5;
    inset = all.map((r) => outsetRing(r, -d));
    if (d < 0.8 || !insetOk(ring, holes, inset)) return false;
  }
  const rise = d * 0.4;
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
 * Monumentos (catedrales, iglesias, conventos, palacios, torres): contrafuertes en los
 * paños largos, crestería con pináculos y, en las torres, cúpula o chapitel.
 */
function monumentDetails(b: Builder, roofB: Builder, bd: Building, ring: Flat, g0: number, yTop: number, color: string, seed: number) {
  const area = Math.abs(signedArea(ring));
  const H = yTop - g0;
  const side = Math.sqrt(area);
  const tower = area < 420 && H > Math.max(18, side * 1.3);
  if (tower) {
    dome(roofB, ring, yTop, side, shade(color, 0.95), hash(seed * 5 + 1) < 0.5);
    return;
  }
  const trim = shade(color, 1.05);
  // contrafuertes cada ~7 m en los lados largos
  const n = ring.length / 2;
  const bh = H * 0.82;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 12 || H < 12) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len, nx = dz, nz = -dx;
    const k = Math.round(len / 7);
    for (let t = 1; t < k; t++) {
      const cx = ax + dx * (len * t) / k, cz = az + dz * (len * t) / k;
      buttress(b, cx, cz, dx, dz, nx, nz, g0, g0 + bh, color);
    }
  }
  if (!bd.holes.length || area > 200) parapet(b, ring, yTop, 1.2, trim, 5);
}

/** Contrafuerte: prisma de 1,2 m × 1 m pegado a la fachada, con remate inclinado. */
function buttress(b: Builder, cx: number, cz: number, dx: number, dz: number, nx: number, nz: number, y0: number, y1: number, color: string) {
  const w = 0.6, d = 1.0;
  const l = [cx - dx * w, cz - dz * w], r = [cx + dx * w, cz + dz * w];
  const lo = [l[0] + nx * d, l[1] + nz * d], ro = [r[0] + nx * d, r[1] + nz * d];
  const S = 3;
  const hv = (y1 - y0) / S;
  quad(b, [lo[0], y0, lo[1]], [ro[0], y0, ro[1]], [lo[0], y1 - 1.2, lo[1]], [ro[0], y1 - 1.2, ro[1]], [nx, 0, nz], color, [0, 0, 0.4, 0, 0, hv, 0.4, hv]);
  quad(b, [l[0], y0, l[1]], [lo[0], y0, lo[1]], [l[0], y1, l[1]], [lo[0], y1 - 1.2, lo[1]], [-dx, 0, -dz], color, [0, 0, 0.33, 0, 0, hv, 0.33, hv]);
  quad(b, [ro[0], y0, ro[1]], [r[0], y0, r[1]], [ro[0], y1 - 1.2, ro[1]], [r[0], y1, r[1]], [dx, 0, dz], color, [0, 0, 0.33, 0, 0, hv, 0.33, hv]);
  // talud superior
  const sl = Math.hypot(1.2, d);
  quad(b, [lo[0], y1 - 1.2, lo[1]], [ro[0], y1 - 1.2, ro[1]], [l[0], y1, l[1]], [r[0], y1, r[1]], [(nx * 1.2) / sl, d / sl, (nz * 1.2) / sl], shade(color, 1.05), [0, 0, 0.4, 0, 0, 0.4, 0.4, 0.4]);
}

/** Cúpula (o chapitel, si pointed) sobre la huella de una torre, con linterna y pináculo. */
function dome(b: Builder, ring: Flat, y: number, side: number, color: string, pointed: boolean) {
  const [cx, cz] = centroidOf(ring);
  const n = ring.length / 2;
  const bands = pointed ? 1 : 5;
  const H = pointed ? side * 1.1 : side * 0.55;
  const level = (t: number) => {
    // t: 0 base, 1 cima. Perfil de cúpula: cuarto de círculo; chapitel: recto
    const k = pointed ? 1 - t : Math.cos((t * Math.PI) / 2);
    const h = pointed ? t * H : Math.sin((t * Math.PI) / 2) * H;
    const pts: number[][] = [];
    for (let i = 0; i < n; i++) pts.push([cx + (ring[i * 2] - cx) * k * 0.92, y + h, cz + (ring[i * 2 + 1] - cz) * k * 0.92]);
    return pts;
  };
  let prev = level(0);
  for (let s = 1; s <= bands; s++) {
    const cur = level(s / bands);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = prev[i], bb = prev[j], c = cur[i], d = cur[j];
      const mx = (a[0] + bb[0]) / 2 - cx, mz = (a[2] + bb[2]) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
      const up = pointed ? 0.5 : (s - 0.5) / bands;
      const nrm = [(mx / ml) * (1 - up), up + 0.1, (mz / ml) * (1 - up)];
      quad(b, a, bb, c, d, nrm, shade(color, 0.92 + 0.08 * (s / bands)), [0, 0, 1, 0, 0, 1, 1, 1]);
    }
    prev = cur;
  }
  pinnacle(b, cx, y + H, cz, Math.max(0.4, side * 0.06), side * 0.35, color);
}

function ringLength(r: Flat) {
  let l = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) l += Math.hypot(r[i] - r[j], r[i + 1] - r[j + 1]);
  return l;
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

/**
 * Azotea de un bloque del ensanche: antepecho de 0,9 m y, en las grandes, el casetón de la
 * escalera y el ascensor. Pocos triángulos, pero rompe la silueta de "caja" vista desde la calle.
 */
function roofTop(b: Builder, roofB: Builder, ring: Flat, holes: Flat[], y: number, color: string, seed: number) {
  lowWall(b, ring, y, 0.9, shade(color, 1.03));
  const area = Math.abs(signedArea(ring));
  if (area < 150 || hash(seed * 7 + 4) > 0.75) return;
  const [cx, cz] = centroidOf(ring);
  if (!pointInRing(cx, cz, ring) || holes.some((h) => pointInRing(cx, cz, h) || distToRing(cx, cz, h) < 3)) return;
  if (distToRing(cx, cz, ring) < 3) return;
  // orientado como el lado más largo
  let best = 0, dx = 1, dz = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ex = ring[i] - ring[j], ez = ring[i + 1] - ring[j + 1], l = Math.hypot(ex, ez);
    if (l > best) { best = l; dx = ex / l; dz = ez / l; }
  }
  const w = 2, dd = 1.6, h = 2.6;
  const c = [[-w, -dd], [w, -dd], [w, dd], [-w, dd]].map(([a, e]) => [cx + dx * a - dz * e, cz + dz * a + dx * e]);
  for (let k = 0; k < 4; k++) {
    const [ax, az] = c[k], [bx, bz] = c[(k + 1) % 4];
    const mx = (ax + bx) / 2 - cx, mz = (az + bz) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
    const lo = shade(color, 0.85);
    quad(b, [ax, y, az], [bx, y, bz], [ax, y + h, az], [bx, y + h, bz], [mx / ml, 0, mz / ml], [lo, lo, color, color], [0, 0, 1, 0, 0, 0.9, 1, 0.9]);
  }
  roofB.flatPoly({ r: c.flat(), holes: [] }, y + h, '#a29e97');
}

function collectWalls(out: WallSeg[], ring: Flat) {
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push({ ax: ring[i * 2], az: ring[i * 2 + 1], bx: ring[j * 2], bz: ring[j * 2 + 1] });
  }
}

function parapets(b: Builder, r: Road, { p, deck }: Deck) {
  const half = r.w / 2 + 0.25;
  for (let i = 0; i < p.length - 2; i += 2) {
    const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
    const ya = deck[i / 2], yb = deck[i / 2 + 1];
    const a0 = ya - 0.6, a1 = ya + 1.0, b0 = yb - 0.6, b1 = yb + 1.0;
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) continue;
    const ox = (-(z1 - z0) / len) * half, oz = ((x1 - x0) / len) * half;
    for (const s of [1, -1]) {
      const ax = x0 + ox * s, az = z0 + oz * s, bx = x1 + ox * s, bz = z1 + oz * s;
      const n = [(ox * s) / half, 0, (oz * s) / half];
      b.tri([ax, a0, az], [bx, b0, bz], [ax, a1, az], n, '#d2b688');
      b.tri([bx, b0, bz], [bx, b1, bz], [ax, a1, az], n, '#d2b688');
    }
  }
}

/** Pasos de cebra en las bocacalles de los cruces de calles con coches. */
function crosswalks(b: Builder, roads: Road[]) {
  const key = (x: number, z: number) => x.toFixed(1) + ',' + z.toFixed(1);
  const ends = new Map<string, { r: Road; i: number; dir: number }[]>();
  const car = roads.filter((r) => CAR_ROADS.has(r.k) && r.k !== 'service' && !r.tu && !r.b);
  for (const r of car) {
    const n = r.p.length / 2;
    for (let i = 0; i < n; i++) {
      const k = key(r.p[i * 2], r.p[i * 2 + 1]);
      let list = ends.get(k);
      if (!list) ends.set(k, (list = []));
      if (i > 0) list.push({ r, i, dir: -1 });
      if (i < n - 1) list.push({ r, i, dir: 1 });
    }
  }
  const y = Y.marking;
  for (const list of ends.values()) {
    if (list.length < 3) continue;
    const maxW = Math.max(...list.map((e) => e.r.w));
    for (const { r, i, dir } of list) {
      const x0 = r.p[i * 2], z0 = r.p[i * 2 + 1];
      const x1 = r.p[(i + dir) * 2], z1 = r.p[(i + dir) * 2 + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const d = maxW / 2 + 1.5;
      if (len < d + 4) continue;
      const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      const rx = -dz, rz = dx;
      const cx = x0 + dx * d, cz = z0 + dz * d;
      const halfW = r.w / 2 - 0.3;
      for (let s = -halfW + 0.25; s < halfW; s += 1.0) {
        const ax = cx + rx * s, az = cz + rz * s;
        const p2 = [ax + dx * 3, az + dz * 3];
        const p3 = [p2[0] + rx * 0.5, p2[1] + rz * 0.5], p4 = [ax + rx * 0.5, az + rz * 0.5];
        b.tri([ax, y, az], [p4[0], y, p4[1]], [p2[0], y, p2[1]], [0, 1, 0], '#f2eee4');
        b.tri([p2[0], y, p2[1]], [p4[0], y, p4[1]], [p3[0], y, p3[1]], [0, 1, 0], '#f2eee4');
      }
    }
  }
}

/** Árboles instanciados en parques y jardines; densidad según superficie. */
function plantTrees(city: City, onRoad: CarriagewayIndex) {
  const pts: { x: number; z: number; s: number; c: number }[] = [];
  let seed = 1;
  for (const g of city.green) {
    if (g.k === 'pitch' || g.k === 'playground') continue;
    const area = Math.abs(signedArea(g.r));
    if (area < 80) continue;
    const want = Math.min(400, Math.floor(area / (g.k === 'forest' || g.k === 'wood' ? 60 : 160)));
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < g.r.length; i += 2) {
      x0 = Math.min(x0, g.r[i]); x1 = Math.max(x1, g.r[i]); z0 = Math.min(z0, g.r[i + 1]); z1 = Math.max(z1, g.r[i + 1]);
    }
    let placed = 0;
    for (let t = 0; t < want * 6 && placed < want; t++) {
      const x = x0 + hash(seed++) * (x1 - x0), z = z0 + hash(seed++) * (z1 - z0);
      if (!pointInRing(x, z, g.r) || g.holes.some((h) => pointInRing(x, z, h))) continue;
      // las zonas verdes de OSM a veces cubren la calzada (medianas, glorietas, bordes de parque)
      if (onRoad.hits(x, z)) continue;
      pts.push({ x, z, s: 0.75 + hash(seed++) * 0.6, c: hash(seed++) });
      placed++;
    }
  }
  const trunk = new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.5, 0);
  const crown = new THREE.IcosahedronGeometry(2.4, 1).scale(1, 1.15, 1).translate(0, 4.6, 0);
  const geo = mergeColored([[trunk, '#6b4e35'], [crown, '#ffffff']]);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, pts.length));
  mesh.count = pts.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const col = new THREE.Color();
  const greens = ['#5f8a3e', '#6f9a45', '#4f7a38', '#7ba150', '#587f3a'];
  pts.forEach((p, i) => {
    q.setFromEuler(e.set(0, p.c * Math.PI * 2, 0));
    m.compose(new THREE.Vector3(p.x, groundY(p.x, p.z) - 0.1, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
    mesh.setMatrixAt(i, m);
    // el tronco también se tiñe, pero su color base oscuro lo mantiene marrón
    mesh.setColorAt(i, col.set(greens[Math.floor(p.c * greens.length) % greens.length]));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'trees';
  return { mesh, count: pts.length };
}

/** ¿Cae (x, z) dentro de algún edificio? Rejilla de 40 m con los anillos que tocan cada celda. */
function insideBuilding(buildings: readonly Building[]) {
  const C = 40, cells = new Map<number, Flat[]>();
  const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);
  for (const b of buildings) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < b.r.length; i += 2) {
      x0 = Math.min(x0, b.r[i]); x1 = Math.max(x1, b.r[i]); z0 = Math.min(z0, b.r[i + 1]); z1 = Math.max(z1, b.r[i + 1]);
    }
    for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) {
      const k = key(i, j);
      let l = cells.get(k);
      if (!l) cells.set(k, (l = []));
      l.push(b.r);
    }
  }
  return (x: number, z: number) => (cells.get(key(Math.floor(x / C), Math.floor(z / C))) ?? []).some((r) => pointInRing(x, z, r));
}

/** Farolas en las aceras, cada ~30 m, alternando lados. */
function streetLamps(city: City, blocked: (x: number, z: number) => boolean) {
  const pos: { x: number; z: number; a: number }[] = [];
  // En los cruces la acera de una calle es la calzada de la otra: la farola se salta si cae sobre una calzada,
  // sobre un puente o dentro de un edificio.
  const onRoad = new CarriagewayIndex(city.roads, 0.9);
  for (const r of city.roads) {
    if (!CAR_ROADS.has(r.k) || r.k === 'service' || r.k === 'living_street' || r.tu || r.b) continue;
    let acc = 12, side = 1;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const x0 = r.p[i], z0 = r.p[i + 1], x1 = r.p[i + 2], z1 = r.p[i + 3];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.01) continue;
      const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      while (acc < len) {
        // el brazo apunta hacia la calzada; en aceras estrechas la farola se arrima al bordillo
        for (const gap of [2.4, 1.2]) {
          const off = (r.w / 2 + gap) * side;
          const lx = x0 + dx * acc - dz * off, lz = z0 + dz * acc + dx * off;
          if (onRoad.hits(lx, lz) || blocked(lx, lz)) continue;
          pos.push({ x: lx, z: lz, a: Math.atan2(dz * side, -dx * side) });
          break;
        }
        acc += 30;
        side = -side;
      }
      acc -= len;
    }
  }
  const pole = new THREE.CylinderGeometry(0.07, 0.11, 4.2, 6).translate(0, 2.1, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 0.9).translate(0, 4.1, 0.45);
  const lamp = new THREE.CylinderGeometry(0.15, 0.08, 0.32, 6).translate(0, 3.95, 0.85);
  const geo = mergeColored([[pole, '#2b2f2c'], [arm, '#2b2f2c'], [lamp, '#f6e7b8']]);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, pos.length));
  mesh.count = pos.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  pos.forEach((p, i) => {
    q.setFromAxisAngle(up, p.a);
    m.compose(new THREE.Vector3(p.x, groundY(p.x, p.z) + Y.sidewalk, p.z), q, one);
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = true;
  mesh.name = 'lamps';
  return { mesh, count: pos.length };
}

/** Une geometrías asignando un color por vértice a cada una. */
export function mergeColored(parts: [THREE.BufferGeometry, string][]) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  for (const [g0, color] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    g.computeVertexNormals();
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    c.set(color);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(c.r, c.g, c.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
