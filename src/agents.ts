import * as THREE from 'three';
import { CARS, CAR_MODELS, carGeometry, carMaterial, farCarGeometry, pickCar, type CarModel } from './models';
import { SPLIT, type Edge, type Graph, type Ring } from './network';
import { pitchAt, surfaceY } from './terrain';
import type { Sight } from './sight';
import type { Light } from './signals';
import { wrapAngle, type Collider, type Obstacle } from './physics';
import { massOf, slide, strike, type Loose } from './shove';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const SPEED: Record<string, number> = { primary: 12.5, secondary: 12, tertiary: 11, trunk: 14, motorway: 16, residential: 8, unclassified: 8 };
const ACCEL = 2.2, BRAKE = 3.2, HARD = 8; // m/s²: arrancar, frenar con calma y frenazo
const GAP = 1.6; // m que se deja con el de delante, parados
const LOOK = 42; // m que se mira por delante
const THINK = 160; // m del jugador a los que cada coche decide más veces por segundo
const DETAIL = 60, HIDE = 900; // m: desde aquí, la malla sencilla; y desde aquí no se dibujan (los tapa la niebla)
const HUMP = 5.2; // m/s sobre un resalto
const ROOM = 100; // m de carril por coche alrededor del jugador: con menos se forman atascos
const EASE = 0.2; // m de lado por m de avance al cambiar de carril
const SLOPE = 0.5; // m de lado por m de avance al rodear un obstáculo
const AROUND = [-2.6, 2.6, -3.4]; // m que prueba a apartarse (negativo, a la izquierda)

interface Car {
  model: CarModel;
  color: string;
  tint: THREE.Color;
  /** Camino: el tramo anterior, el actual y los siguientes ya elegidos (para saber por dónde va a girar). */
  path: Edge[];
  /** Por cada tramo del camino, lo que entra desplazado de su carril (m a la derecha): se corrige según avanza. */
  lat: number[];
  /** Lo que barre en el último cruce que ha mirado. */
  sweep: { e: Edge; next: Edge; pts: number[] } | null;
  t: number;
  v: number;
  /** Carril que prefiere, contando desde la derecha. */
  lane: number;
  yaw: number;
  x: number;
  z: number;
  /** Medio largo. */
  half: number;
  /** Segundos parado por otro coche o por alguien, y segundos que le quedan de abrirse paso. */
  stuck: number;
  force: number;
  /** Metros que le quedan por retroceder para dejar salir a otro, y segundos que se queda después esperándolo. */
  back: number;
  yield: number;
  /** Lo que lo tiene parado es otro coche. */
  jam: boolean;
  /** Quiere avanzar y no cabe: toca a otro. */
  knot: boolean;
  /** Cruces que tiene reservados. */
  claims: Claim[];
  /** Segundos esperando su turno en un cruce. */
  wait: number;
  /** Lo que se aparta de su carril para rodear un obstáculo (m, positivo a la derecha), y a cuánto quiere llegar. */
  side: number;
  want: number;
  /** Última velocidad decidida, y tiempo desde entonces. */
  goal: number;
  since: number;
  /** Tras un golpe va suelto, patinando, hasta que se para. */
  loose: Loose | null;
  /** Lo que le falta para volver a su carril. */
  off: { x: number; z: number; yaw: number } | null;
}

/** Paso reservado por un cruce: por dónde va, y los metros que le faltan para entrar (`line`) y para dejarlo libre (`left`). */
interface Claim { node: number; from: Edge; to: Edge; pts: number[]; line: number; left: number; ring?: Ring }

/** Alguien o algo ante lo que el tráfico frena: posición y radio. `solid`: no se va a apartar, se puede rodear. */
export interface Hazard { x: number; z: number; r: number; solid?: boolean }

const offsetOf = (e: Edge, lane: number) => e.lanes[Math.min(lane, e.lanes.length - 1)] ?? 0;

/** Tráfico: coches que recorren la red real por sus carriles, respetando sentidos, semáforos y distancias. */
type Body = Pick<Car, 'x' | 'z' | 'yaw' | 'half' | 'model'>;
const SKIN = 0.08; // m de chapa que no cuentan: los retrovisores y las esquinas redondeadas

/** Metros que se meten uno en otro dos coches (0 si no se tocan): ejes separadores de sus dos rectángulos. */
export function overlap(a: Body, b: Body): number {
  const dx = b.x - a.x, dz = b.z - a.z, wa = CARS[a.model].W / 2 - SKIN, wb = CARS[b.model].W / 2 - SKIN, turn = b.yaw - a.yaw;
  const c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn)), la = a.half - SKIN, lb = b.half - SKIN;
  let min = Infinity;
  for (const [yaw, l, w, ol, ow] of [[a.yaw, la, wa, lb, wb], [b.yaw, lb, wb, la, wa]]) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    min = Math.min(min, l + ol * c + ow * s - Math.abs(dx * fx + dz * fz), w + ol * s + ow * c - Math.abs(dx * fz - dz * fx));
    if (min <= 0) return 0;
  }
  return min;
}

export class Traffic {
  readonly group = new THREE.Group();
  /** Estado de un semáforo (lo conecta main con `Signals`). Sin él se circula como si estuvieran en verde. */
  light: (s: { g: number; f: 0 | 1 }) => Light = () => 'verde';
  /** Paredes y vehículos con los que choca un coche que ha salido despedido (los conecta main). */
  collider: Collider | null = null;
  around: (x: number, z: number) => Obstacle[] = (x, z) => this.near(x, z, 7);
  private cars: Car[] = [];
  /** Por modelo, la malla de cerca y la de lejos. */
  private meshes = new Map<CarModel, [THREE.InstancedMesh, THREE.InstancedMesh]>();
  private rnd = rng(42);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private col = new THREE.Color();
  private grid = new Map<number, Car[]>();
  private readonly fresh = { x: Infinity, z: 0, edges: [] as Edge[], cap: 0 };
  /** Quién tiene reservado cada cruce, y quién lleva más tiempo esperando en él. */
  private readonly claims = new Map<number, { c: Car; k: Claim }[]>();
  /** Coches que hay en cada glorieta, contando los que ya tienen permiso para entrar. */
  private readonly rings = new Map<Ring, number>();
  private readonly waiting = new Map<number, { c: Car; pts: number[] }>();
  private a: [number, number] = [0, 0];
  private b: [number, number] = [0, 0];

  constructor(private g: Graph, count: number) {
    for (const e of g.randomEdges(count, this.rnd)) {
      const model = pickCar(this.rnd()), colors = CARS[model].colors;
      const c: Car = {
        model, color: '', tint: new THREE.Color(), path: [], lat: [], sweep: null, t: 0, v: 0, lane: this.rnd() < 0.65 ? 0 : 1,
        yaw: 0, x: 0, z: 0, half: CARS[model].L / 2, stuck: 0, force: 0, back: 0, yield: 0, jam: false, knot: false, loose: null, off: null, claims: [], wait: 0, side: 0, want: 0, goal: 0, since: (this.cars.length % 3) * 0.008, // no todos en el mismo fotograma
      };
      c.tint.set(c.color = colors[Math.floor(this.rnd() * colors.length)]);
      this.start(c, e, this.rnd() * e.len);
      this.cars.push(c);
    }
    const mat = carMaterial();
    for (const model of CAR_MODELS) {
      const n = this.cars.filter((c) => c.model === model).length;
      if (!n) continue;
      const make = (geo: THREE.BufferGeometry, name: string) => {
        const im = new THREE.InstancedMesh(geo, mat, n);
        im.castShadow = true;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.setColorAt(0, this.col.set('#ffffff'));
        im.instanceColor!.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false;
        im.name = name;
        this.group.add(im);
        return im;
      };
      this.meshes.set(model, [make(carGeometry(model), `traffic-${model}`), make(farCarGeometry(model), `traffic-${model}-lejos`)]);
    }
  }

  get count() { return this.cars.length; }
  /** Para las pruebas y el minimapa. */
  get all(): readonly Readonly<Car>[] { return this.cars; }

  private start(c: Car, e: Edge, t: number) {
    c.lat = [0, 0];
    c.sweep = null;
    c.path = [e, e]; // sin tramo anterior conocido se repite el actual (no se usa para curvar)
    c.t = t;
    c.v = 0;
    c.stuck = c.force = c.back = c.yield = c.wait = c.side = c.want = 0;
    c.loose = c.off = null;
    this.release(c);
    this.extend(c);
    this.pose(c);
  }

  /** Elige por dónde seguirá hasta tener `LOOK` m de camino por delante. */
  private extend(c: Car) {
    let ahead = c.path.slice(1).reduce((s, e) => s + e.len, 0) - c.t;
    while (ahead < LOOK + 10) {
      const last = c.path[c.path.length - 1], a = this.g.nodes[last.from], b = this.g.nodes[last.to];
      let opts = this.g.out[last.to].filter((o) => o.to !== last.from);
      const through = opts.filter((o) => !this.g.deadEnd(o)); // en un callejón solo entra quien no tiene otra
      if (through.length) opts = through;
      if (!opts.length) opts = this.g.out[last.to];
      if (!opts.length) return;
      if (last.lanes.length > 1 && opts.length > 1 && !last.ring) opts = this.turns(c, last, opts);
      // tira a seguir recto y por calles de su categoría; girar es lo menos frecuente
      const w = opts.map((o) => {
        const n = this.g.nodes[o.to], dot = ((b.x - a.x) * (n.x - b.x) + (b.z - a.z) * (n.z - b.z)) / (last.len * o.len);
        if (last.ring) return 1; // en una glorieta cada salida vale lo mismo que seguir: si no, dan vueltas y la llenan
        return (0.15 + Math.max(0, dot) ** 2) * (o.kind === last.kind ? 1.6 : 1);
      });
      let k = this.rnd() * w.reduce((s, v) => s + v, 0);
      const next = opts[w.findIndex((v) => (k -= v) < 0)] ?? opts[0];
      this.drift(c, last, next);
      c.path.push(next);
      ahead += next.len;
    }
  }

  /**
   * Salidas que puede tomar desde su carril sin cruzarse por delante del de al lado: desde el derecho, la que sigue más recta
   * y las de su derecha; desde los demás, esa y las de su izquierda.
   */
  private turns(c: Car, last: Edge, opts: Edge[]) {
    const a = this.g.nodes[last.from], b = this.g.nodes[last.to], yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const left = opts.map((o) => { const n = this.g.nodes[o.to]; return wrapAngle(Math.atan2(n.x - b.x, n.z - b.z) - yaw); });
    const on = left.reduce((s, v) => (Math.abs(v) < Math.abs(s) ? v : s));
    return opts.filter((_, i) => (Math.min(c.lane, last.lanes.length - 1) ? left[i] >= on : left[i] <= on));
  }

  /** Al seguir recto hacia una calzada con otros carriles, se pasa al suyo poco a poco, aunque los tramos midan 2 m. */
  private drift(c: Car, e: Edge, n: Edge) {
    const a = this.g.nodes[e.from], b = this.g.nodes[e.to], q = this.g.nodes[n.to];
    const bend = ((b.x - a.x) * (q.x - b.x) + (b.z - a.z) * (q.z - b.z)) / (e.len * n.len);
    c.lat.push(bend < 0.6 || c.path.length < 2 ? 0 : this.lateral(c, c.path.length - 1, e.len) - offsetOf(n, c.lane) - (n.shift?.[0] ?? 0));
  }
  /** Metros a la derecha del eje por los que va a `d` m del comienzo del tramo `i` de su camino. */
  private lateral(c: Car, i: number, d: number) {
    const e = c.path[i], k = Math.max(0, Math.min(1, d / e.len)), l = c.lat[i];
    return offsetOf(e, c.lane) + (e.shift ? e.shift[0] * (1 - k) + e.shift[1] * k : 0) + Math.sign(l) * Math.max(0, Math.abs(l) - Math.max(0, d) * EASE);
  }

  /** Radio con el que se redondea el paso de un tramo al siguiente. */
  private corner(e: Edge, n: Edge) { return Math.min(6.5, e.len / 2, n.len / 2); }

  /** Punto del carril a `t` m del comienzo del tramo `i` del camino (se sale por los dos lados sin problema). */
  private at(c: Car, i: number, t: number, out: [number, number]) {
    const path = c.path;
    while (t > path[i].len && i + 1 < path.length) t -= path[i++].len;
    while (t < 0 && i > 1) t += path[--i].len;
    if (t < 0 && i === 1 && path[0] !== path[1]) { i = 0; t += path[0].len; }
    const on = (j: number, d: number, o: [number, number]) => {
      const e = path[j], a = this.g.nodes[e.from], b = this.g.nodes[e.to], dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len, off = this.lateral(c, j, d);
      o[0] = a.x + dx * d - dz * off;
      o[1] = a.z + dz * d + dx * off;
      return [dx, dz] as const;
    };
    const e = path[i], next = path[i + 1], prev = i > 0 && path[i - 1] !== e ? path[i - 1] : undefined;
    let from = i, to = i, u = -1, r = 0;
    if (next && t > e.len - (r = this.corner(e, next))) { to = i + 1; u = (t - e.len + r) / (2 * r); }
    else if (prev && t < (r = this.corner(prev, e))) { from = i - 1; u = 0.5 + t / (2 * r); }
    if (u < 0) { on(i, t, out); return; }
    // curva de Bézier entre los dos carriles, con el vértice donde se cortan
    const p0: [number, number] = [0, 0], p2: [number, number] = [0, 0];
    const d0 = on(from, path[from].len - r, p0), d2 = on(to, r, p2), cross = d0[0] * d2[1] - d0[1] * d2[0];
    let cx = (p0[0] + p2[0]) / 2, cz = (p0[1] + p2[1]) / 2;
    if (Math.abs(cross) > 0.17) {
      const k = ((p2[0] - p0[0]) * d2[1] - (p2[1] - p0[1]) * d2[0]) / cross;
      if (k > 0 && k < 25) { cx = p0[0] + d0[0] * k; cz = p0[1] + d0[1] * k; }
    }
    const v = 1 - u;
    out[0] = v * v * p0[0] + 2 * v * u * cx + u * u * p2[0];
    out[1] = v * v * p0[1] + 2 * v * u * cz + u * u * p2[1];
  }

  /** Sitúa el coche con cada eje sobre el carril: así gira como un coche y no como una peonza. */
  private pose(c: Car) {
    const w = CARS[c.model].wb / 2;
    this.at(c, 1, c.t + w, this.a);
    this.at(c, 1, c.t - w, this.b);
    c.x = (this.a[0] + this.b[0]) / 2;
    c.z = (this.a[1] + this.b[1]) / 2;
    const dx = this.a[0] - this.b[0], dz = this.a[1] - this.b[1];
    if (dx * dx + dz * dz > 0.01) c.yaw = Math.atan2(dx, dz);
    if (c.side) { c.x -= Math.cos(c.yaw) * c.side; c.z += Math.sin(c.yaw) * c.side; }
  }

  /** Sitúa el coche contando con lo que se aparta de su carril; devuelve lo que le queda por volver a él tras un golpe. */
  private settle(c: Car, slip: number, dt: number): Car['off'] {
    this.pose(c);
    if (c.side !== c.want) c.yaw = wrapAngle(c.yaw - slip);
    if (!c.off) return null;
    // vuelve a su carril según avanza, no de lado
    const k = Math.exp(-dt * Math.abs(c.v) * 0.28), o = { x: c.off.x * k, z: c.off.z * k, yaw: c.off.yaw * k };
    c.x += o.x; c.z += o.z; c.yaw = wrapAngle(c.yaw + o.yaw);
    return Math.hypot(o.x, o.z) < 0.03 && Math.abs(o.yaw) < 0.01 ? null : o;
  }

  /** Coche en el que se ha metido al moverse desde (x, z, yaw), si lo hay. */
  private bumps(c: Car, x: number, z: number, yaw: number) {
    let hit: Car | undefined;
    this.nearby(c.x, c.z, (o) => {
      if (o === c || (o.x - c.x) ** 2 + (o.z - c.z) ** 2 > (o.half + c.half + 2) ** 2) return false;
      const now = overlap(c, o), was = now > 0 ? overlap({ x, z, yaw, half: c.half, model: c.model }, o) : 0;
      // si ya se tocaban, puede moverse mientras se separen
      if (now <= 0 || now < was || (was > 0.3 && (o.x - c.x) ** 2 + (o.z - c.z) ** 2 > (o.x - x) ** 2 + (o.z - z) ** 2)) return false;
      hit = o;
      return true;
    });
    return hit;
  }

  /** Dos coches trabados: el que no tiene el paso retrocede un poco, y con él los que tenga detrás. */
  private untangle(c: Car, o: Car) {
    if (o.loose || Math.abs(o.v) > 0.1) return;
    if (c.back > 0) { if (o.back <= 0) { o.back = c.back + 0.3; o.yield = 1; } return; }
    if (c.stuck < 4 || o.back > 0 || o.yield > 0 || this.gapTo(c, o) > 0) return; // el de delante no estorba: ya se irá
    const first = this.gapTo(o, c) > 0 ? true : c.claims.length !== o.claims.length ? c.claims.length > o.claims.length : this.cars.indexOf(c) < this.cars.indexOf(o);
    const who = first ? o : c;
    who.back = 2;
    who.yield = 4;
  }

  /** Trae cerca del jugador, fuera de su vista, a los coches que han quedado lejos. */
  private follow(p: { x: number; z: number }) {
    const f = this.fresh;
    if ((p.x - f.x) ** 2 + (p.z - f.z) ** 2 > 60 * 60) {
      f.x = p.x; f.z = p.z;
      f.edges = this.g.randomEdges(80, this.rnd, { x: p.x, z: p.z, r0: 130, r1: 380 });
      f.cap = this.g.laneLength(p.x, p.z, 430) / ROOM;
    }
    if (!f.edges.length) return;
    // solo los que caben: traerlos todos llenaba las calles hasta bloquear los cruces
    let room = f.cap;
    for (const c of this.cars) if ((c.x - p.x) ** 2 + (c.z - p.z) ** 2 < 430 * 430) room--;
    if (room < 1) return;
    let moved = 0;
    for (const c of this.cars) {
      if ((c.x - p.x) ** 2 + (c.z - p.z) ** 2 < 430 * 430) continue;
      const e = f.edges[Math.floor(this.rnd() * f.edges.length)], a = this.g.nodes[e.from], b = this.g.nodes[e.to];
      // no aparece encima de otro
      if (this.cars.some((o) => Math.hypot(o.x - (a.x + b.x) / 2, o.z - (a.z + b.z) / 2) < 20)) continue;
      this.start(c, e, e.len / 2);
      if (++moved > 6 || moved > room - 1) break;
    }
  }

  /** Mueve un coche suelto y, cuando se para, decide si sigue su camino o se queda siniestrado. */
  private tumble(c: Car, dt: number, player?: { x: number; z: number }) {
    const b = c.loose!;
    slide(b, dt, this.collider, this.around(b.x, b.z).filter((o) => o.ref !== c));
    c.x = b.x; c.z = b.z; c.yaw = b.yaw; c.v = 0;
    if (player && Math.hypot(b.x - player.x, b.z - player.z) > 110) return this.respawn(c, player);
    if (b.rest < 1.8) return;
    // retoma su camino a la altura en la que ha quedado, aunque haya patinado hasta otro tramo
    let best = Infinity, at = 1, t = 0;
    for (let i = 1; i < c.path.length; i++) {
      const e = c.path[i], p = this.g.nodes[e.from], q = this.g.nodes[e.to], dx = (q.x - p.x) / e.len, dz = (q.z - p.z) / e.len;
      const k = Math.max(0, Math.min(e.len - 0.01, (b.x - p.x) * dx + (b.z - p.z) * dz)), d = Math.hypot(p.x + dx * k - b.x, p.z + dz * k - b.z);
      if (d < best - 0.01) { best = d; at = i; t = k; }
    }
    c.path.splice(0, at - 1);
    c.lat.splice(0, at - 1);
    this.extend(c);
    c.t = t;
    this.pose(c);
    const off = { x: b.x - c.x, z: b.z - c.z, yaw: wrapAngle(b.yaw - c.yaw) };
    if (Math.hypot(off.x, off.z) < 7 && Math.abs(off.yaw) < 1.45) { c.loose = null; c.off = off; }
    else b.rest = -6; // demasiado cruzado: ahí se queda
    c.x = b.x; c.z = b.z; c.yaw = b.yaw;
  }

  /** `hazards`: el jugador, su coche, la policía o los peatones cercanos. `sight`: para no dibujar los que no se ven. */
  update(dt: number, hazards: readonly Hazard[] = [], player?: { x: number; z: number }, sight?: Sight) {
    if (player) this.follow(player);
    this.grid.clear();
    this.rings.clear();
    for (const c of this.cars) {
      const on = c.path[1].ring ?? c.claims.find((q) => q.ring)?.ring;
      if (on) this.rings.set(on, (this.rings.get(on) ?? 0) + 1);
      const k = this.key(c.x, c.z), l = this.grid.get(k);
      if (l) l.push(c); else this.grid.set(k, [c]);
    }
    for (const pair of this.meshes.values()) for (const im of pair) im.count = 0;
    for (const c of this.cars) {
      if (c.loose) { if (c.claims.length) this.release(c); this.tumble(c, dt, player); }
      else {
        // nadie decide 60 veces por segundo: los de cerca, unas 30, y los que están lejos, unas 20
        c.since += dt;
        if (!player || c.since > ((c.x - player.x) ** 2 + (c.z - player.z) ** 2 < THINK * THINK ? 0.024 : 0.05)) {
          c.goal = this.targetSpeed(c, hazards, c.since);
          c.since = 0;
        }
        if (c.back <= 0) c.yield = Math.max(0, c.yield - dt);
        const target = c.back > 0 ? -1.2 : c.yield > 0 ? 0 : c.goal;
        const rate = target < c.v ? (target < c.v - 3 ? HARD : BRAKE * 1.4) : ACCEL * CARS[c.model].pep;
        c.v += Math.sign(target - c.v) * Math.min(Math.abs(target - c.v), rate * dt);
        const { t, side, x, z, yaw } = c, slip = c.v < 0 ? 0 : Math.max(-1, Math.min(1, (c.want - side) / 0.6)) * SLOPE;
        if (c.back > 0) c.back = Math.max(0, c.back - (0.4 + Math.max(0, -c.v)) * dt); // si no tiene sitio detrás, deja de intentarlo
        c.t += c.v * dt;
        c.side = c.v < 0 ? side : Math.abs(c.want - side) < 0.02 ? c.want : side + slip * c.v * dt;
        const off = this.settle(c, slip, dt);
        const hit = c.v ? this.bumps(c, x, z, yaw) : undefined;
        if (c.v) c.knot = !!hit;
        if (hit) { // no cabe: se queda donde estaba, pase lo que pase con las prioridades
          c.t = t; c.side = side; c.x = x; c.z = z; c.yaw = yaw;
          this.untangle(c, hit);
          c.v = 0;
        } else c.off = off;
        for (const k of c.claims) { k.left -= c.v * dt; k.line -= c.v * dt; }
        if (c.claims.some((k) => k.left <= 0)) this.release(c, (k) => k.left <= 0);
        while (c.t >= c.path[1].len && c.path.length > 2) { c.t -= c.path[1].len; c.path.shift(); c.lat.shift(); }
        if (c.t >= c.path[1].len) this.respawn(c);
        this.extend(c);
        // atascado sin remedio y donde nadie lo ve: sigue en otra calle
        if (player && c.stuck > 40 && Math.hypot(c.x - player.x, c.z - player.z) > (c.stuck > 90 ? 45 : 130)) this.respawn(c, player);
      }
      const away = player ? (c.x - player.x) ** 2 + (c.z - player.z) ** 2 : 0;
      if (away > HIDE * HIDE) continue;
      const y = surfaceY(c.x, c.z), tall = CARS[c.model].H;
      if (sight && !sight.spot(c.x, y, c.z, tall, c.half + tall * 2)) continue;
      this.e.set(pitchAt(c.x, c.z, c.yaw, CARS[c.model].wb), c.yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.p.set(c.x, y, c.z);
      const im = this.meshes.get(c.model)![(sight ? sight.away(c.x, c.z) : Math.sqrt(away)) > DETAIL ? 1 : 0], j = im.count++;
      im.setMatrixAt(j, this.m.compose(this.p, this.q, this.one));
      im.setColorAt(j, c.tint);
    }
    for (const pair of this.meshes.values()) for (const im of pair) {
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor!.needsUpdate = true;
    }
  }

  /** Suelta los cruces reservados (todos, o los que cumplan `which`). */
  private release(c: Car, which: (k: Claim) => boolean = () => true) {
    c.claims = c.claims.filter((k) => {
      if (!which(k)) return true;
      const l = this.claims.get(k.node), i = l?.findIndex((q) => q.k === k) ?? -1;
      if (i >= 0) l!.splice(i, 1);
      return false;
    });
    for (const [n, w] of this.waiting) if (w.c === c) this.waiting.delete(n);
  }

  /** Medio ancho del cruce en un nodo: a esa distancia hay que esperar para no estorbar a los que lo atraviesan. */
  private boxOf(node: number) {
    let r = this.box.get(node);
    if (r === undefined) this.box.set(node, r = Math.min(8, Math.max(...this.g.out[node].map((e) => e.w), 4) / 2 + 1.2));
    return r;
  }
  private readonly box = new Map<number, number>();

  /** A cuántos metros del nodo espera quien llega por `e`: fuera del paso de las demás calles. */
  private lineOf(e: Edge) { return this.clearOf(e.to, e.from); }

  /**
   * Metros desde `node`, por la calle que va hacia `far`, en los que un coche aún estorba a los de otra calle. Si otra sale
   * casi en paralelo son muchos más que el medio ancho del cruce.
   */
  private clearOf(node: number, far: number) {
    const key = node * 65536 + far;
    let r = this.lines.get(key);
    if (r !== undefined) return r;
    r = this.boxOf(node);
    const n = this.g.nodes[node], unit = (i: number) => { const q = this.g.nodes[i], l = Math.hypot(q.x - n.x, q.z - n.z); return [(q.x - n.x) / l, (q.z - n.z) / l]; };
    const [ux, uz] = unit(far);
    for (const o of [...this.g.out[node], ...this.g.into(node)]) {
      const i = o.from === node ? o.to : o.from;
      if (i === far) continue;
      const [vx, vz] = unit(i), dot = ux * vx + uz * vz;
      if (dot < 0.1 || (dot > SPLIT && this.g.splits(node))) continue;
      r = Math.max(r, Math.min(15, (o.w / 2 + 1.4) / Math.max(0.1, Math.abs(ux * vz - uz * vx))));
    }
    this.lines.set(key, r);
    return r;
  }
  private readonly lines = new Map<number, number>();

  /** Por dónde pasa un coche al atravesar el nodo del final del tramo `i`, en puntos cada poco más de un metro. */
  private through(c: Car, i: number, box: number) {
    const e = c.path[i], next = c.path[i + 1], m = c.sweep;
    if (m && m.e === e && m.next === next) return m.pts;
    // morro, centro y cola: al girar no pasan por el mismo sitio
    const pts: number[] = [], reach = box + c.half, w = CARS[c.model].wb / 2, tip = c.half - 0.9, a = this.a, b = this.b;
    for (let s = -Math.max(box, this.lineOf(e)); s <= reach; s += 1.3) {
      this.at(c, i, e.len + s + w, a);
      this.at(c, i, e.len + s - w, b);
      const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, fx = ((a[0] - b[0]) / l) * tip, fz = ((a[1] - b[1]) / l) * tip;
      pts.push(x + fx, z + fz, x, z, x - fx, z - fz);
      if (tip > 3) pts.push(x + fx / 2, z + fz / 2, x - fx / 2, z - fz / 2);
    }
    c.sweep = { e, next, pts };
    return pts;
  }

  /** ¿Se estorban dos trayectorias por un mismo cruce? */
  private clash(a: number[], b: number[], ca: Car, cb: Car) {
    const room = (CARS[ca.model].W + CARS[cb.model].W) / 2 + 0.3;
    for (let i = 0; i < a.length; i += 2) for (let j = 0; j < b.length; j += 2) if ((a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2 < room * room) return true;
    return false;
  }

  /**
   * Pide paso por el cruce del final del tramo `i` (a `d` m) y por los que vengan tan seguidos que no quepa entre medias.
   * Se concede si nadie que lo tenga reservado se cruza con él y hay sitio al otro lado: así nadie se queda parado en
   * medio, que es lo que encadenaba los atascos.
   */
  private claim(c: Car, i: number, d: number): boolean {
    const got: Claim[] = [], len = c.half * 2;
    for (let n = 0; ; n++) {
      const e = c.path[i], node = e.to, box = this.boxOf(node), next = c.path[i + 1];
      if (!next) break;
      if (!c.claims.some((k) => k.node === node)) {
        if ((c.jam && c.stuck > 2) || this.behind(c, i, node)) return false;
        const pts = this.through(c, i, box);
        // glorieta: manda quien circula por ella, y si está llena se espera fuera
        const ring = next.ring && next.ring !== e.ring ? next.ring : undefined;
        if (ring) {
          const p = this.g.nodes[node];
          if ((this.rings.get(ring) ?? 0) >= ring.cap) return false;
          if (this.nearby(p.x, p.z, (o) => o !== c && o.path[1].ring === ring && !o.loose && o.v > 0.5 && this.comesTo(o, node, 3 + o.v))) return false;
        }
        // abriéndose paso solo adelanta a quien también está parado
        const forced = c.force > 0;
        if (this.claims.get(node)?.some((q) => q.c !== c && (q.k.from !== e || q.c.lane !== c.lane) && this.clash(pts, q.k.pts, c, q.c))) return false;
        if (!forced && !e.ring) {
          // quien lleva mucho esperando va antes (salvo en la glorieta: parar a quien circula es lo que la bloquea)
          const w = this.waiting.get(node);
          if (w && w.c !== c && w.c.wait > c.wait + 5 && w.c.path[1] !== e && this.clash(pts, w.pts, c, w.c)) return false;
        }
        got.push({ node, from: e, to: next, pts, line: d - this.lineOf(e) - c.half, left: d + this.clearOf(node, next.to) + c.half, ring });
      }
      // el siguiente cruce está tan cerca que el coche no cabe entre los dos: hacen falta ambos
      if (n < 4 && this.g.isJunction(next.to) && next.len < box + this.lineOf(next) + len) { i++; d += next.len; continue; }
      // sitio para él y para los que ya van hacia la misma salida
      const out = this.clearOf(node, next.to), room = out + len + (this.claims.get(node) ?? []).reduce((m, q) => m + (q.c !== c && q.k.to === next && this.sameLane(c, q.c, next) ? q.c.half * 2 + GAP : 0), 0);
      // si el siguiente cruce está cerca, los que van delante tendrán que parar ahí aunque ahora se muevan
      let near = next.len;
      for (let k = i + 1; near < 35 && c.path[k + 1] && !this.g.isJunction(c.path[k].to); k++) near += c.path[k + 1].len;
      for (let s = out; s <= room; s += 1.8) {
        this.at(c, i, e.len + s, this.b);
        const [x, z] = this.b;
        if (this.nearby(x, z, (o) => o !== c && (o.v < 1 || (near < 35 && !o.claims.some((k) => k.line > 0))) && Math.cos(o.yaw - c.yaw) > -0.6 && this.touches(o, x, z, 0.4))) return false;
      }
      break;
    }
    for (const k of got) {
      const l = this.claims.get(k.node);
      if (l) l.push({ c, k }); else this.claims.set(k.node, [{ c, k }]);
      c.claims.push(k);
      if (k.ring) this.rings.set(k.ring, (this.rings.get(k.ring) ?? 0) + 1);
      if (this.waiting.get(k.node)?.c === c) this.waiting.delete(k.node);
    }
    return true;
  }

  /** ¿Tiene delante, en su carril, a otro que aún no ha pedido paso por ese nodo? Reservar antes que él los bloquea a los dos. */
  private behind(c: Car, i: number, node: number) {
    let s = 0;
    for (let k = 1; k <= i; s += c.path[k++].len) {
      const e = c.path[k], p = this.g.nodes[e.from], q = this.g.nodes[e.to];
      if (this.nearby((p.x + q.x) / 2, (p.z + q.z) / 2, (o) => o !== c && !o.loose && o.path[1] === e && this.sameLane(c, o, e) && s + o.t > c.t && !o.claims.some((q) => q.node === node))) return true;
    }
    return false;
  }
  private sameLane(a: Car, b: Car, e: Edge) { return offsetOf(e, a.lane) === offsetOf(e, b.lane); }

  /** Metros que lleva `o` por delante de `c` por el camino de `c`, si va por él y por su carril (NaN si no). */
  private gapTo(c: Car, o: Car) {
    // acaban de separarse: iba delante por el mismo tramo
    if (o.path[0] !== o.path[1]) for (let k = 1, s = -c.t; k < c.path.length && s < 30; s += c.path[k++].len) if (c.path[k] === o.path[0] && c.path[k + 1] !== o.path[1] && o.t < 12) return this.sameLane(c, o, o.path[0]) ? s + o.path[0].len + o.t : NaN;
    for (let k = 1, s = -c.t; k < c.path.length && s < 30; s += c.path[k++].len) if (c.path[k] === o.path[1]) return this.sameLane(c, o, o.path[1]) ? s + o.t : NaN;
    return NaN;
  }

  /** ¿Va a pasar el morro de `o` por ese nodo en menos de `m` metros? */
  private comesTo(o: Car, node: number, m: number) {
    for (let i = 1, d = -o.t - o.half; i < o.path.length && d < m; i++) if ((d += o.path[i].len) < m && o.path[i].to === node) return d > -o.half * 2;
    return false;
  }

  private key(x: number, z: number) { return Math.floor(x / 24) * 4096 + Math.floor(z / 24); }
  private nearby(x: number, z: number, test: (o: Car) => boolean) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (this.grid.get(this.key(x + i * 24, z + j * 24))?.some(test)) return true;
    return false;
  }

  private targetSpeed(c: Car, hazards: readonly Hazard[], dt: number) {
    const stopAt = (d: number, brake = BRAKE) => Math.sqrt(Math.max(0, 2 * brake * d));
    let v = Math.min(CARS[c.model].top, 1.1) * (SPEED[c.path[1].kind] ?? 8);
    // --- curvas, cambios de vía, resaltos, líneas de detención y cruces que vienen ---
    let d = -c.t, held = false, queued = false;
    for (let i = 1; i < c.path.length && d < LOOK; i++) {
      const e = c.path[i], next = c.path[i + 1];
      if (e.stops) for (const s of e.stops) {
        const line = d + s.t - c.half - 0.4;
        if (line <= (c.v < 2 ? -2 : -0.6)) continue; // ya ha pasado
        if (!s.sig) { v = Math.min(v, Math.hypot(3.5, stopAt(line))); continue; }
        const l = this.light(s.sig);
        // en ámbar pasa quien ya no puede parar con comodidad
        if (l === 'rojo' || (l === 'ambar' && (c.v < 3 || line > (c.v * c.v) / (2 * BRAKE * 1.3)))) { v = Math.min(v, stopAt(line)); held = true; }
      }
      if (e.humps) for (const h of e.humps) if (d + h > -c.half - 1) v = Math.min(v, Math.hypot(HUMP, stopAt(d + h - c.half - 1.5)));
      d += e.len;
      if (!next) break;
      if (!held && !queued && this.g.isJunction(e.to) && !c.claims.some((k) => k.node === e.to)) {
        const gap = d - this.lineOf(e) - c.half;
        if (gap < 3 + (c.v * c.v) / (2 * BRAKE) + c.v * 0.5 && gap > -c.half && !this.claim(c, i, d)) {
          v = Math.min(v, stopAt(gap - 0.2));
          queued = true;
          if (c.v < 0.5) {
            c.wait += dt;
            const w = this.waiting.get(e.to);
            if (!w || (w.c !== c && w.c.wait < c.wait)) this.waiting.set(e.to, { c, pts: this.through(c, i, this.boxOf(e.to)) });
          }
        }
      }
      const a = this.g.nodes[e.from], b = this.g.nodes[e.to], n = this.g.nodes[next.to];
      const dot = ((b.x - a.x) * (n.x - b.x) + (b.z - a.z) * (n.z - b.z)) / (e.len * next.len);
      const slow = dot < 0.5 ? 4 : dot < 0.85 ? 6.5 : dot < 0.95 ? 9.5 : Infinity;
      if (slow < v) v = Math.min(v, Math.hypot(slow, stopAt(d - 4)));
      v = Math.min(v, Math.hypot(SPEED[next.kind] ?? 8, stopAt(d)));
    }
    if (!queued) c.wait = 0;
    // --- quien haya en el camino: se mira a lo largo de su trayectoria, no en línea recta ---
    const reach = c.half + 4 + (c.v * c.v) / (2 * BRAKE) + c.v * 0.6;
    const near: Hazard[] = [], cars: Car[] = [];
    for (const h of hazards) if (Math.abs(h.x - c.x) < reach + 6 && Math.abs(h.z - c.z) < reach + 6) near.push(h);
    this.nearby(c.x, c.z, (o) => {
      if (o === c || Math.abs(o.x - c.x) > reach + 6 || Math.abs(o.z - c.z) > reach + 6) return false;
      const dot = Math.cos(o.yaw - c.yaw);
      if (dot < -0.6 && !o.loose && !c.want && !(this.gapTo(c, o) > 0)) return false; // viene de frente por su carril
      if (dot >= -0.6 && !o.loose && this.leads(c, o)) return false;
      cars.push(o);
      return false;
    });
    let blocked = false, solid = false;
    if (near.length || cars.length) {
      const wide = CARS[c.model].W / 2;
      scan: for (let s = c.half; s < reach; s += 1.5) {
        const [x, z] = this.ahead(c, s, c.want);
        for (const h of near) if (Math.hypot(h.x - x, h.z - z) < h.r + wide) {
          v = Math.min(v, stopAt(s - c.half - (h.solid && !c.want ? 4 : 1.5), 5));
          blocked = true;
          solid = !!h.solid;
          break scan;
        }
        for (const o of cars) {
          if (!this.touches(o, x, z, wide)) continue;
          // detrás de otro se puede ir a su velocidad si hay hueco
          const lead = Math.max(0, o.v * Math.cos(o.yaw - c.yaw));
          v = Math.min(v, Math.hypot(lead, stopAt(s - c.half - (o.loose ? 4 : GAP) - lead * 0.5)));
          if (s - c.half < GAP + lead * 0.3) v = Math.min(v, lead * 0.8);
          blocked = o.v < 0.5;
          solid = !!o.loose;
          break scan;
        }
      }
    }
    c.jam = blocked && !solid && cars.length > 0;
    c.force = Math.max(0, c.force - dt);
    c.stuck = (blocked || c.knot || c.wait > 0) && c.v < 0.3 ? c.stuck + dt : 0;
    // parado por otro coche antes de entrar en un cruce: lo suelta, porque ese otro puede estar esperándolo
    if (c.jam && c.stuck > 2 && c.claims.some((k) => k.line > 0)) this.release(c, (k) => k.line > 0);
    // --- rodear lo que no se va a mover, si hay sitio ---
    if (solid && c.stuck > 2 && !c.want) c.want = AROUND.find((w) => this.passable(c, w, near)) ?? 0;
    else if (c.want && (c.stuck > 6 || this.passable(c, 0, near))) c.want = 0;
    if (c.stuck > 14 && c.force <= 0 && !solid) c.force = 3;
    return v;
  }

  /** Punto por el que pasará a `s` m, contando con que se va apartando hasta `want`. */
  private ahead(c: Car, s: number, want: number): [number, number] {
    this.at(c, 1, c.t + s, this.a);
    const [x, z] = this.a, d = want - c.side, off = c.side + Math.sign(d) * Math.min(Math.abs(d), Math.max(0, s) * SLOPE);
    if (!off) return [x, z];
    this.at(c, 1, c.t + s + 0.5, this.b);
    const dx = this.b[0] - x, dz = this.b[1] - z, l = Math.hypot(dx, dz) || 1;
    return [x - (dz / l) * off, z + (dx / l) * off];
  }

  /** ¿Toca la carrocería de `o` (un segmento con su ancho) a quien pasa por (x, z)? */
  private touches(o: Car, x: number, z: number, wide: number) {
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), k = Math.max(-o.half + 0.9, Math.min(o.half - 0.9, (x - o.x) * fx + (z - o.z) * fz));
    return Math.hypot(o.x + fx * k - x, o.z + fz * k - z) <= wide + 0.75;
  }

  /**
   * ¿Va `c` por delante de `o`? Donde se juntan dos calles los dos se ven delante: manda el que va más adelantado, y nunca
   * esperan los dos a la vez.
   */
  private leads(c: Car, o: Car) {
    // en el mismo carril el orden lo da el camino, también a media curva
    const lead = this.gapTo(c, o), lag = this.gapTo(o, c);
    if (lead > 0.05) return false;
    if (lag > 0.05) return true;
    const dx = o.x - c.x, dz = o.z - c.z;
    if (Math.cos(o.yaw - c.yaw) < 0.3) return false;
    const mine = -(dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw)), his = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
    return Math.abs(mine - his) < 0.05 ? this.cars.indexOf(c) < this.cars.indexOf(o) : mine > his;
  }

  /** ¿Puede ir `want` m apartado de su carril los próximos metros sin salirse de la calzada ni dar con nadie? */
  private passable(c: Car, want: number, near: readonly Hazard[]) {
    const e = c.path[1], at = offsetOf(e, c.lane) + want, wide = CARS[c.model].W / 2;
    if (want && Math.abs(at) > e.w / 2 - wide + 0.2) return false;
    for (let s = want ? c.half : -c.half - 1; s < (want ? 24 : 9); s += 1.2) {
      const [x, z] = this.ahead(c, s, want);
      if (near.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + wide)) return false;
      if (this.nearby(x, z, (o) => o !== c && this.touches(o, x, z, wide))) return false;
    }
    return true;
  }

  /** ¿Llega algún coche a (x, z) sin tiempo de parar con calma? Lo miran los peatones antes de cruzar. */
  coming(x: number, z: number) {
    return this.nearby(x, z, (c) => {
      if (c.v < 1.2 && !c.loose) return false;
      const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
      return d < c.half + 3 + (c.v * c.v) / (2 * BRAKE) + c.v * 0.4 && dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw) > -c.half;
    });
  }

  private respawn(c: Car, far?: { x: number; z: number }) {
    for (let i = 0; i < 12; i++) {
      const [e] = far ? this.g.randomEdges(1, this.rnd, { x: far.x, z: far.z, r0: 130, r1: 380 }) : this.g.randomEdges(1, this.rnd);
      if (!e) return;
      this.start(c, e, e.len / 2);
      if (!this.cars.some((o) => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 14)) return; // no aparece encima de otro
    }
  }

  /** Coches cerca de un punto (para que el jugador no los atraviese). */
  near(x: number, z: number, r: number): Obstacle[] {
    const out: Obstacle[] = [];
    for (const c of this.cars) {
      if (Math.abs(c.x - x) > r + c.half || Math.abs(c.z - z) > r + c.half) continue;
      const wide = CARS[c.model].W / 2, mass = massOf(CARS[c.model]);
      out.push({
        x: c.x, z: c.z, yaw: c.yaw, v: c.v, half: c.half, wide, mass, ref: c,
        vx: c.loose ? c.loose.vx : Math.sin(c.yaw) * c.v, vz: c.loose ? c.loose.vz : Math.cos(c.yaw) * c.v,
        push: (jx, jz, px, pz) => {
          c.loose ??= { x: c.x, z: c.z, yaw: c.yaw, vx: Math.sin(c.yaw) * c.v, vz: Math.cos(c.yaw) * c.v, w: 0, half: c.half, wide, mass, rest: 0 };
          strike(c.loose, jx, jz, px, pz);
        },
      });
    }
    return out;
  }

  /** Claxon: los que estén atascados cerca se abren paso. */
  honk(x: number, z: number) { for (const c of this.cars) if (c.v < 1 && !c.loose && Math.hypot(c.x - x, c.z - z) < 22) c.force = 2.5; }

  /**
   * El jugador se sube al coche más cercano (a menos de `r` m): devuelve su posición, orientación, modelo y color,
   * y ese coche del tráfico reaparece en otro punto de la red para que no haya dos iguales.
   */
  takeNearest(x: number, z: number, r: number): { x: number; z: number; yaw: number; color: string; model: CarModel } | null {
    let best: Car | null = null, bestD = r;
    for (const c of this.cars) {
      // distancia a la carrocería, no al centro: al autobús también se sube por delante
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), k = Math.max(-c.half + 1, Math.min(c.half - 1, (x - c.x) * fx + (z - c.z) * fz));
      const d = Math.hypot(c.x + fx * k - x, c.z + fz * k - z);
      if (d < bestD) { bestD = d; best = c; }
    }
    if (!best) return null;
    const out = { x: best.x, z: best.z, yaw: best.yaw, color: best.color, model: best.model };
    this.respawn(best);
    return out;
  }
}

// Los peatones viven en people.ts; se reexportan aquí para no tocar quien ya los importa.
export { Crowd } from './people';
