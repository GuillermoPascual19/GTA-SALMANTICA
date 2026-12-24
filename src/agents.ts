import * as THREE from 'three';
import { CARS, CAR_MODELS, carGeometry, carMaterial, pickCar, type CarModel } from './models';
import type { Edge, Graph } from './network';
import { pitchAt, surfaceY } from './terrain';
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
const PATIENCE = 20; // segundos cediendo en una glorieta antes de colarse
const JAM = 45; // segundos atrapado tras los que un coche lejano sale del atasco
const LOOK = 42; // m que se mira por delante

interface Car {
  model: CarModel;
  color: string;
  /** Camino: el tramo anterior, el actual y los siguientes ya elegidos (para saber por dónde va a girar). */
  path: Edge[];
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
  /** Segundos atrapado sin llegar a moverse de verdad. */
  jam: number;
  force: number;
  /** Tras un golpe va suelto, patinando, hasta que se para. */
  loose: Loose | null;
  /** Lo que le falta para volver a su carril. */
  off: { x: number; z: number; yaw: number } | null;
}

/** Alguien o algo ante lo que el tráfico frena: posición y radio. */
export interface Hazard { x: number; z: number; r: number }

const offsetOf = (e: Edge, lane: number) => e.lanes[Math.min(lane, e.lanes.length - 1)] ?? 0;

/** Tráfico: coches que recorren la red real por sus carriles, respetando sentidos, semáforos y distancias. */
export class Traffic {
  readonly group = new THREE.Group();
  /** Estado de un semáforo (lo conecta main con `Signals`). Sin él se circula como si estuvieran en verde. */
  light: (s: { g: number; f: 0 | 1 }) => Light = () => 'verde';
  /** Paredes y vehículos con los que choca un coche que ha salido despedido (los conecta main). */
  collider: Collider | null = null;
  around: (x: number, z: number) => Obstacle[] = (x, z) => this.near(x, z, 7);
  private cars: Car[] = [];
  private meshes = new Map<CarModel, THREE.InstancedMesh>();
  private rnd = rng(42);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private col = new THREE.Color();
  private grid = new Map<number, Car[]>();
  private readonly fresh = { x: Infinity, z: 0, edges: [] as Edge[] };
  private a: [number, number] = [0, 0];
  private b: [number, number] = [0, 0];

  constructor(private g: Graph, count: number) {
    for (const e of g.randomEdges(count, this.rnd)) {
      const model = pickCar(this.rnd()), colors = CARS[model].colors;
      const c: Car = {
        model, color: colors[Math.floor(this.rnd() * colors.length)], path: [], t: 0, v: 0, lane: this.rnd() < 0.65 ? 0 : 1,
        yaw: 0, x: 0, z: 0, half: CARS[model].L / 2, stuck: 0, jam: 0, force: 0, loose: null, off: null,
      };
      this.start(c, e, this.rnd() * e.len);
      this.cars.push(c);
    }
    const mat = carMaterial();
    for (const model of CAR_MODELS) {
      const n = this.cars.filter((c) => c.model === model).length;
      if (!n) continue;
      const im = new THREE.InstancedMesh(carGeometry(model), mat, n);
      im.castShadow = true;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.name = `traffic-${model}`;
      this.meshes.set(model, im);
      this.group.add(im);
    }
    this.paint();
  }

  get count() { return this.cars.length; }
  /** Para las pruebas y el minimapa. */
  get all(): readonly Readonly<Car>[] { return this.cars; }

  private paint() {
    const used = new Map<CarModel, number>();
    for (const c of this.cars) {
      const j = used.get(c.model) ?? 0;
      used.set(c.model, j + 1);
      this.meshes.get(c.model)!.setColorAt(j, this.col.set(c.color));
    }
    for (const im of this.meshes.values()) if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  private start(c: Car, e: Edge, t: number) {
    c.path = [e, e]; // sin tramo anterior conocido se repite el actual (no se usa para curvar)
    c.t = t;
    c.v = 0;
    c.stuck = c.force = c.jam = 0;
    c.loose = c.off = null;
    this.extend(c);
    this.pose(c);
  }

  /** Elige por dónde seguirá hasta tener `LOOK` m de camino por delante. */
  private extend(c: Car) {
    let ahead = c.path.slice(1).reduce((s, e) => s + e.len, 0) - c.t;
    while (ahead < LOOK + 10) {
      const last = c.path[c.path.length - 1], a = this.g.nodes[last.from], b = this.g.nodes[last.to];
      let opts = this.g.out[last.to].filter((o) => o.to !== last.from);
      if (!opts.length) opts = this.g.out[last.to];
      if (!opts.length) return;
      // tira a seguir recto y por calles de su categoría; girar es lo menos frecuente
      const w = opts.map((o) => {
        const n = this.g.nodes[o.to], dot = ((b.x - a.x) * (n.x - b.x) + (b.z - a.z) * (n.z - b.z)) / (last.len * o.len);
        return (0.15 + Math.max(0, dot) ** 2) * (o.kind === last.kind ? 1.6 : 1);
      });
      let k = this.rnd() * w.reduce((s, v) => s + v, 0);
      const next = opts[w.findIndex((v) => (k -= v) < 0)] ?? opts[0];
      c.path.push(next);
      ahead += next.len;
    }
  }

  /** Radio con el que se redondea el paso de un tramo al siguiente. */
  private corner(e: Edge, n: Edge) { return Math.min(6.5, e.len / 2, n.len / 2); }

  /** Punto del carril a `t` m del comienzo del tramo `i` del camino (se sale por los dos lados sin problema). */
  private at(c: Car, i: number, t: number, out: [number, number]) {
    const path = c.path;
    while (t > path[i].len && i + 1 < path.length) t -= path[i++].len;
    while (t < 0 && i > 1) t += path[--i].len;
    if (t < 0 && i === 1 && path[0] !== path[1]) { i = 0; t += path[0].len; }
    const on = (e: Edge, d: number, o: [number, number]) => {
      const a = this.g.nodes[e.from], b = this.g.nodes[e.to], dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len, off = offsetOf(e, c.lane);
      o[0] = a.x + dx * d - dz * off;
      o[1] = a.z + dz * d + dx * off;
      return [dx, dz] as const;
    };
    const e = path[i], next = path[i + 1], prev = i > 0 && path[i - 1] !== e ? path[i - 1] : undefined;
    let from = e, to = e, u = -1, r = 0;
    if (next && t > e.len - (r = this.corner(e, next))) { to = next; u = (t - e.len + r) / (2 * r); }
    else if (prev && t < (r = this.corner(prev, e))) { from = prev; u = 0.5 + t / (2 * r); }
    if (u < 0) { on(e, t, out); return; }
    // curva de Bézier entre los dos carriles, con el vértice donde se cortan
    const p0: [number, number] = [0, 0], p2: [number, number] = [0, 0];
    const d0 = on(from, from.len - r, p0), d2 = on(to, r, p2), cross = d0[0] * d2[1] - d0[1] * d2[0];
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
  }

  /** Trae cerca del jugador, fuera de su vista, a los coches que han quedado lejos. */
  private follow(p: { x: number; z: number }) {
    const f = this.fresh;
    if ((p.x - f.x) ** 2 + (p.z - f.z) ** 2 > 60 * 60) {
      f.x = p.x; f.z = p.z;
      f.edges = this.g.randomEdges(80, this.rnd, { x: p.x, z: p.z, r0: 130, r1: 380 });
    }
    if (!f.edges.length) return;
    let moved = 0;
    for (const c of this.cars) {
      if ((c.x - p.x) ** 2 + (c.z - p.z) ** 2 < 430 * 430) continue;
      const e = f.edges[Math.floor(this.rnd() * f.edges.length)], a = this.g.nodes[e.from], b = this.g.nodes[e.to];
      // no aparece encima de otro
      if (this.cars.some((o) => Math.hypot(o.x - (a.x + b.x) / 2, o.z - (a.z + b.z) / 2) < 16)) continue;
      this.start(c, e, e.len / 2);
      if (++moved > 6) break;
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
    this.extend(c);
    c.t = t;
    this.pose(c);
    const off = { x: b.x - c.x, z: b.z - c.z, yaw: wrapAngle(b.yaw - c.yaw) };
    if (Math.hypot(off.x, off.z) < 7 && Math.abs(off.yaw) < 1.45) { c.loose = null; c.off = off; }
    else b.rest = -6; // demasiado cruzado: ahí se queda
    c.x = b.x; c.z = b.z; c.yaw = b.yaw;
  }

  /** `hazards`: el jugador, su coche, la policía o los peatones cercanos. */
  update(dt: number, hazards: readonly Hazard[] = [], player?: { x: number; z: number }) {
    if (player) this.follow(player);
    const key = (x: number, z: number) => Math.floor(x / 24) * 4096 + Math.floor(z / 24);
    this.grid.clear();
    for (const c of this.cars) {
      const k = key(c.x, c.z), l = this.grid.get(k);
      if (l) l.push(c); else this.grid.set(k, [c]);
    }
    const used = new Map<CarModel, number>();
    for (const c of this.cars) {
      if (c.loose) this.tumble(c, dt, player);
      else {
        const target = this.targetSpeed(c, hazards, key, dt);
        const rate = target < c.v ? (target < c.v - 3 ? HARD : BRAKE * 1.4) : ACCEL * CARS[c.model].pep;
        c.v += Math.sign(target - c.v) * Math.min(Math.abs(target - c.v), rate * dt);
        c.t += c.v * dt;
        while (c.t >= c.path[1].len && c.path.length > 2) { c.t -= c.path[1].len; c.path.shift(); }
        if (c.t >= c.path[1].len) this.respawn(c);
        // un nudo que no se deshace solo no debe llegar a parar la ciudad: lejos de la vista, el coche sale de él
        else if (player && c.jam > JAM && Math.hypot(c.x - player.x, c.z - player.z) > 90) this.respawn(c, player);
        this.extend(c);
        this.pose(c);
        if (c.off) {
          // vuelve a su carril según avanza, no de lado
          const k = Math.exp(-dt * c.v * 0.28), o = c.off;
          o.x *= k; o.z *= k; o.yaw *= k;
          c.x += o.x; c.z += o.z; c.yaw = wrapAngle(c.yaw + o.yaw);
          if (Math.hypot(o.x, o.z) < 0.03 && Math.abs(o.yaw) < 0.01) c.off = null;
        }
      }
      this.e.set(pitchAt(c.x, c.z, c.yaw, CARS[c.model].wb), c.yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.p.set(c.x, surfaceY(c.x, c.z), c.z);
      const j = used.get(c.model) ?? 0;
      used.set(c.model, j + 1);
      this.meshes.get(c.model)!.setMatrixAt(j, this.m.compose(this.p, this.q, this.one));
    }
    for (const im of this.meshes.values()) im.instanceMatrix.needsUpdate = true;
  }

  private targetSpeed(c: Car, hazards: readonly Hazard[], key: (x: number, z: number) => number, dt: number) {
    const stopAt = (d: number, brake = BRAKE) => Math.sqrt(Math.max(0, 2 * brake * d));
    let v = Math.min(CARS[c.model].top, 1.1) * (SPEED[c.path[1].kind] ?? 8);
    // --- curvas, cambios de vía y líneas de detención que vienen ---
    let d = -c.t, yielding = false;
    for (let i = 1; i < c.path.length && d < LOOK; i++) {
      const e = c.path[i], next = c.path[i + 1];
      if (e.stop) {
        const line = d + e.stop.t - c.half - 0.4;
        if (line > -0.6) {
          if (e.stop.sig) {
            const l = this.light(e.stop.sig);
            // en ámbar pasa quien ya no puede parar con comodidad
            if (l === 'rojo' || (l === 'ambar' && line > (c.v * c.v) / (2 * BRAKE * 1.3))) v = Math.min(v, stopAt(line));
          } else v = Math.min(v, Math.hypot(3.5, stopAt(line)));
        }
      }
      d += e.len;
      if (!next) break;
      const a = this.g.nodes[e.from], b = this.g.nodes[e.to], n = this.g.nodes[next.to];
      const dot = ((b.x - a.x) * (n.x - b.x) + (b.z - a.z) * (n.z - b.z)) / (e.len * next.len);
      // al entrar en una glorieta se cede el paso a quien llega por el anillo
      if (next.ring && !e.ring && c.force <= 0 && c.jam < PATIENCE) {
        const line = d - next.w / 2 - c.half - 1;
        if (line > -1.5 && line < 25 && this.ringBusy(b, key)) { v = Math.min(v, stopAt(line)); yielding = true; }
      }
      const slow = dot < 0.5 ? 4 : dot < 0.85 ? 6.5 : dot < 0.95 ? 9.5 : Infinity;
      if (slow < v) v = Math.min(v, Math.hypot(slow, stopAt(d - 4)));
      v = Math.min(v, Math.hypot(SPEED[next.kind] ?? 8, stopAt(d)));
    }
    // --- quien haya en el camino: se mira a lo largo de su trayectoria, no en línea recta ---
    const reach = c.half + 4 + (c.v * c.v) / (2 * BRAKE) + c.v * 0.6;
    const near: Hazard[] = [], cars: { o: Car; dot: number }[] = [];
    for (const h of hazards) if (Math.abs(h.x - c.x) < reach + 3 && Math.abs(h.z - c.z) < reach + 3) near.push(h);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of this.grid.get(key(c.x + i * 24, c.z + j * 24)) ?? []) {
      if (o === c || Math.abs(o.x - c.x) > reach + 6 || Math.abs(o.z - c.z) > reach + 6) continue;
      const dot = Math.cos(o.yaw - c.yaw);
      if (dot < -0.6) continue; // viene de frente por su carril
      if (c.force > 0 && dot < 0.8) continue; // cruce bloqueado: se abre paso
      // en el mismo sentido nadie espera a quien lleva detrás: si dos se incorporan a la vez, pasa el que va por delante.
      // Medido sobre el rumbo de los dos, nunca se esperan mutuamente
      if (dot > 0.6 && (o.x - c.x) * (Math.sin(c.yaw) + Math.sin(o.yaw)) + (o.z - c.z) * (Math.cos(c.yaw) + Math.cos(o.yaw)) < 0) continue;
      cars.push({ o, dot });
    }
    let blocked = false;
    if (near.length || cars.length) {
      const wide = CARS[c.model].W / 2;
      scan: for (let s = c.half; s < reach; s += 1.5) {
        this.at(c, 1, c.t + s, this.a);
        const [x, z] = this.a;
        for (const h of near) if (c.force <= 0 && Math.hypot(h.x - x, h.z - z) < h.r + wide) {
          v = Math.min(v, stopAt(s - c.half - 1.5, 5));
          blocked = true;
          break scan;
        }
        for (const { o } of cars) {
          // el otro coche, como un segmento con su ancho
          const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), k = Math.max(-o.half + 0.9, Math.min(o.half - 0.9, (x - o.x) * fx + (z - o.z) * fz));
          if (Math.hypot(o.x + fx * k - x, o.z + fz * k - z) > wide + 0.75) continue;
          // detrás de otro se puede ir a su velocidad si hay hueco
          const lead = Math.max(0, o.v * Math.cos(o.yaw - c.yaw));
          v = Math.min(v, Math.hypot(lead, stopAt(s - c.half - GAP - lead * 0.5)));
          if (s - c.half < GAP + lead * 0.3) v = Math.min(v, lead * 0.8);
          blocked = o.v < 0.5;
          break scan;
        }
      }
    }
    c.force = Math.max(0, c.force - dt);
    c.stuck = blocked && c.v < 0.3 ? c.stuck + dt : 0;
    if (c.stuck > 9) { c.stuck = 0; c.force = 3; }
    c.jam = c.v > 1.5 ? 0 : blocked || (yielding && c.v < 0.3) ? c.jam + dt : c.jam;
    return v;
  }

  /** Si alguien que ya va por el anillo de una glorieta está a punto de pasar por `n`, o parado encima. */
  private ringBusy(n: { x: number; z: number }, key: (x: number, z: number) => number) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of this.grid.get(key(n.x + i * 24, n.z + j * 24)) ?? []) {
      if (!o.path[1].ring) continue;
      const dx = n.x - o.x, dz = n.z - o.z, ahead = dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw);
      if (Math.hypot(dx, dz) < 15 && ahead > -o.half - 1.5) return true;
    }
    return false;
  }

  private respawn(c: Car, far?: { x: number; z: number }) {
    const list = this.g.randomEdges(8, this.rnd, far && { x: far.x, z: far.z, r0: 130, r1: 380 });
    // no aparece encima de otro
    const e = list.find((q) => { const n = this.g.nodes[q.from]; return !this.cars.some((o) => o !== c && Math.hypot(o.x - n.x, o.z - n.z) < 12); }) ?? list[0];
    if (e) this.start(c, e, 0);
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
