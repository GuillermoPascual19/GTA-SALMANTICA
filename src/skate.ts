import * as THREE from 'three';
import type { Combo } from './combo';
import type { Player } from './player';
import { nearestOnSpine, pushOut, substeps, wrapAngle, type Collider, type Obstacle } from './physics';
import { CarriagewayIndex, CAR_ROADS } from './roads';
import { SpatialGrid } from './spatialGrid';
import { surfaceAt, type Rail } from './terrain';
import type { Road } from './types';

/** Algo menos que la del personaje: hace falta tiempo en el aire para girar la tabla. */
const G = 13;
const TOP = 9.5; // m/s remando; cuesta abajo se pasa
const LIMIT = 16;
const POP = [3.1, 5.4] as const; // velocidad de salida del ollie: toque (0,37 m) y cargado del todo (1,1 m)
const CHARGE = 0.55; // segundos para cargarlo del todo
const COYOTE = 0.12;
const STEP_UP = 0.35;
const RADIUS = 0.35;
const HEIGHT = 1.7;
const SPIN = 6.4; // rad/s en el aire
const CROOKED = 0.95; // rad de desvío con los que todavía se aterriza
const SLAM = 5.5; // m/s contra una pared que tiran al suelo
const DOWN = 1.5; // segundos en el suelo
const DECK = 0.13; // altura de la tabla

/** Borde por el que se puede deslizar: un bordillo o el pretil de un puente. */
export interface Edge { ax: number; az: number; bx: number; bz: number; /** Altura sobre lo que se pisa. */ up: number }

/** Bordes de la ciudad: los bordillos de las calles con acera (sin los cruces) y los pretiles de los puentes. */
export class Edges {
  private readonly grid = new SpatialGrid<Edge>(8);
  count = 0;

  constructor(roads: readonly Road[], rails: readonly Rail[]) {
    const lanes = new CarriagewayIndex(roads, 0.4);
    for (const r of roads) {
      if (!CAR_ROADS.has(r.k) || r.k === 'living_street' || r.k === 'service' || r.tu || r.b) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const dx = r.p[i + 2] - r.p[i], dz = r.p[i + 3] - r.p[i + 1], l = Math.hypot(dx, dz);
        if (l < 1) continue;
        // a trozos, para saltarse los que caen dentro de un cruce
        const n = Math.ceil(l / 8);
        for (const s of [1, -1]) for (let k = 0; k < n; k++) {
          const at = (t: number): [number, number] => [r.p[i] + dx * t - (dz / l) * s * (r.w / 2 + 0.12), r.p[i + 1] + dz * t + (dx / l) * s * (r.w / 2 + 0.12)];
          const [ax, az] = at(k / n), [bx, bz] = at((k + 1) / n);
          if (!lanes.hits((ax + bx) / 2, (az + bz) / 2, r)) this.push({ ax, az, bx, bz, up: 0.02 });
        }
      }
    }
    for (const r of rails) this.push({ ax: r.ax, az: r.az, bx: r.bx, bz: r.bz, up: 0.95 });
  }

  push(e: Edge) { this.grid.addSegment(e, e, 1.2); this.count++; }

  /** Borde más cercano a (x, z) a menos de `r` m cuya altura cuadre con `y`. `skip`: el que se acaba. */
  nearest(x: number, z: number, y: number, r: number, skip?: Edge): { e: Edge; t: number; y: number } | null {
    let best: { e: Edge; t: number; y: number } | null = null, bd = r * r;
    for (const e of this.grid.near(x, z) ?? []) {
      if (e === skip) continue;
      const p = this.project(e, x, z), d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d >= bd) continue;
      const top = topOf(e, p.x, p.z, y);
      if (y - top > 0.45 || top - y > 0.3) continue;
      bd = d;
      best = { e, t: p.t, y: top };
    }
    return best;
  }

  private project(e: Edge, x: number, z: number) {
    const dx = e.bx - e.ax, dz = e.bz - e.az, t = Math.max(0, Math.min(1, ((x - e.ax) * dx + (z - e.az) * dz) / (dx * dx + dz * dz || 1)));
    return { x: e.ax + dx * t, z: e.az + dz * t, t };
  }
}

const topOf = (e: Edge, x: number, z: number, y: number) => surfaceAt(x, z, y + 1.2 - e.up) + e.up;

export interface SkateInput { x: number; z: number; ollie: boolean; flip: boolean; grab: boolean; grind: boolean }
/** Lo que ha pasado en el fotograma, para el sonido y los avisos. */
export interface SkateEvents { pop: boolean; land: number; bail: string | null; grind: boolean }

type State = 'roll' | 'air' | 'grind' | 'down';
const FLIPS = { none: ['Kickflip', 150], left: ['Heelflip', 170], right: ['Pop shove-it', 130], back: ['Tre flip', 280] } as const;
type Flip = keyof typeof FLIPS;

/** El jugador subido al monopatín: remar, girar, ollie, piruetas, deslizarse por bordes y equilibrio. */
export class Skater {
  readonly board = new THREE.Group();
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  /** Hacia dónde apunta la tabla. */
  yaw = 0;
  yawRate = 0;
  push = 0;
  state: State = 'roll';
  /** Equilibrio al deslizarse o ir sobre dos ruedas: ±1 es perderlo. */
  balance = 0;
  manual = false;
  readonly events: SkateEvents = { pop: false, land: 0, bail: null, grind: false };

  private speedNow = 0;
  private charge = 0;
  private held = { ollie: false, flip: false };
  private airTime = 0;
  private popped = false;
  private spin = 0;
  private flip: { kind: Flip; t: number } | null = null;
  private grab = 0;
  private downFor = 0;
  private wobble = 0;
  private edge: { e: Edge; t: number; dir: 1 | -1 } | null = null;
  private cool = 0; // tras soltar un borde, un momento sin volver a engancharse
  private stride = 0;
  private crouch = 0;
  private time = 0;
  private readonly deck = new THREE.Group();

  constructor(private readonly edges: Edges, private readonly combo: Combo, private readonly rnd: () => number = Math.random) {
    this.deck.add(boardMesh());
    this.board.add(this.deck);
    this.board.visible = false;
  }

  /** Velocidad hacia delante (m/s). */
  get speed() { return this.speedNow; }
  get busy() { return this.state === 'air' || this.state === 'grind' || this.manual; }
  get grounded() { return this.state === 'roll'; }
  /** Rumbo de la marcha, sin los giros que se dan en el aire: es el que sigue la cámara. */
  get heading() { return Math.hypot(this.vel.x, this.vel.z) > 0.8 ? Math.atan2(this.vel.x, this.vel.z) : this.yaw; }
  /** Ante quién se aparta la gente. */
  get threat() { return { x: this.pos.x, z: this.pos.z, y: this.pos.y, vx: this.vel.x, vz: this.vel.z, yaw: this.yaw, ks: [0], r: 0.6 }; }

  mount(p: THREE.Vector3, yaw: number, speed = 0) {
    this.pos.copy(p);
    this.yaw = yaw;
    this.speedNow = Math.max(0, speed);
    this.vel.set(Math.sin(yaw) * this.speedNow, 0, Math.cos(yaw) * this.speedNow);
    this.state = 'roll';
    this.manual = false;
    this.flip = this.edge = null;
    this.charge = this.airTime = this.spin = this.grab = this.balance = this.cool = this.downFor = this.yawRate = this.push = 0;
    this.held.ollie = this.held.flip = true; // la tecla con la que se sube no cuenta
    this.board.visible = true;
  }

  /** Caída: se pierde el combo y se tarda un momento en levantarse. */
  bail(why: string) {
    if (this.state === 'down') return;
    this.state = 'down';
    this.downFor = DOWN;
    this.manual = false;
    this.edge = this.flip = null;
    this.events.bail = why;
    this.vel.multiplyScalar(0.5);
    this.speedNow = 0;
  }

  update(dt: number, i: SkateInput, collider: Collider, obstacles: readonly Obstacle[]) {
    const ev = this.events, v0 = this.speedNow;
    ev.pop = ev.grind = false; ev.land = 0; ev.bail = null;
    this.time += dt;
    this.cool = Math.max(0, this.cool - dt);
    // ollie: se carga manteniendo y sale al soltar
    let pop = -1;
    if (i.ollie && (!this.held.ollie || this.charge > 0)) this.charge = Math.min(CHARGE, this.charge + dt);
    if (!i.ollie && this.charge > 0) { pop = this.charge / CHARGE; this.charge = 0; }
    this.held.ollie = i.ollie;
    const flip = i.flip && !this.held.flip;
    this.held.flip = i.flip;
    if (pop >= 0 && (this.state === 'grind' || this.state === 'roll' || (this.state === 'air' && !this.popped && this.airTime < COYOTE))) this.pop(pop);
    if (flip && this.state === 'air' && !this.flip) this.flip = { kind: i.z > 0.4 ? 'back' : i.x < -0.4 ? 'left' : i.x > 0.4 ? 'right' : 'none', t: 0 };

    const { n, h } = substeps(dt);
    for (let k = 0; k < n; k++) {
      if (this.state === 'roll') this.roll(h, i, collider, obstacles);
      else if (this.state === 'air') this.fly(h, i, collider, obstacles);
      else if (this.state === 'grind') this.slide(h, i);
      else this.lie(h, collider);
    }
    if (dt > 0) this.push = this.state === 'roll' ? (this.speedNow - v0) / dt : 0;
  }

  private pop(k: number) {
    if (this.state === 'grind') this.leave();
    this.state = 'air';
    this.manual = false;
    this.vel.y = Math.max(0, this.vel.y) + POP[0] + (POP[1] - POP[0]) * k;
    this.takeOff();
    this.popped = true;
    this.events.pop = true;
    this.combo.add('Ollie', 40 + 60 * k);
  }

  private takeOff() { this.airTime = this.spin = this.grab = 0; this.flip = null; this.popped = false; }

  private roll(dt: number, i: SkateInput, collider: Collider, obstacles: readonly Obstacle[]) {
    const p = this.pos, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), top = p.y + STEP_UP;
    const grade = Math.max(-0.35, Math.min(0.35, surfaceAt(p.x + fx * 0.6, p.z + fz * 0.6, top) - surfaceAt(p.x - fx * 0.6, p.z - fz * 0.6, top)) / 1.2);
    let v = this.speedNow;
    if (i.z < -0.1 && !this.manual && this.charge === 0) v += Math.max(0, 1 - v / TOP) * 5.5 * -i.z * dt;
    if (i.z > 0.1 && !this.manual) v = Math.max(0, v - 7 * i.z * dt);
    v -= grade * 9.81 * 0.75 * dt; // las cuestas se notan
    v -= Math.sign(v) * Math.min(Math.abs(v), (0.22 + v * v * 0.006) * dt);
    this.speedNow = v = Math.max(-2, Math.min(LIMIT, v));
    this.yawRate += (-i.x * (2.7 / (1 + Math.abs(v) * 0.075)) * Math.min(1, 0.35 + Math.abs(v) / 2) - this.yawRate) * Math.min(1, dt * 9);
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    this.vel.set(Math.sin(this.yaw) * v, 0, Math.cos(this.yaw) * v);

    if (i.grind && Math.abs(v) > 1.5) {
      if (!this.manual) { this.manual = true; this.balance = this.wobble = 0; this.combo.add('Equilibrio', 60); }
      this.combo.extend('Equilibrio', dt * 90);
      if (this.tip(dt, i.z, 1)) { this.manual = false; if (Math.abs(v) > 5) return this.bail('Has perdido el equilibrio'); }
    } else this.manual = false;

    p.x += this.vel.x * dt;
    p.z += this.vel.z * dt;
    if (this.hit(collider, obstacles)) return;
    const floor = surfaceAt(p.x, p.z, p.y + STEP_UP);
    if (p.y - floor > 0.3) { this.state = 'air'; this.takeOff(); this.vel.y = 0; this.manual = false; } else p.y = floor;
  }

  private fly(dt: number, i: SkateInput, collider: Collider, obstacles: readonly Obstacle[]) {
    const p = this.pos, v = this.vel;
    this.airTime += dt;
    v.y -= G * dt;
    this.yawRate += (-i.x * SPIN - this.yawRate) * Math.min(1, dt * 12);
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    this.spin += this.yawRate * dt;
    if (this.flip && this.flip.t < 1) this.flip.t = Math.min(1, this.flip.t + dt / 0.42);
    if (i.grab && this.airTime > 0.12) this.grab += dt;
    p.addScaledVector(v, dt);
    if (this.hit(collider, obstacles)) return;
    // engancharse a un borde: cayendo, con la tecla pulsada y yendo más o menos en su dirección
    const flat = Math.hypot(v.x, v.z);
    if (i.grind && v.y < 0.5 && this.cool === 0 && flat > 1.5) {
      const hit = this.edges.nearest(p.x, p.z, p.y, 0.75);
      if (hit) {
        const l = Math.hypot(hit.e.bx - hit.e.ax, hit.e.bz - hit.e.az), along = (v.x * (hit.e.bx - hit.e.ax) + v.z * (hit.e.bz - hit.e.az)) / l;
        if (Math.abs(along) > flat * 0.6) return this.lock(hit.e, hit.t, along);
      }
    }
    const floor = surfaceAt(p.x, p.z, p.y + STEP_UP);
    if (p.y > floor || v.y > 0) return;
    p.y = floor;
    this.land(-v.y);
  }

  /** Suma lo hecho en el aire. false si la tabla no estaba bajo los pies. */
  private settle() {
    if (this.flip && this.flip.t < 0.8) return false;
    if (this.flip) { const [name, points] = FLIPS[this.flip.kind]; this.combo.add(name, points); }
    const turns = Math.round(Math.abs(this.spin) / Math.PI) * 180;
    if (turns) this.combo.add(`Giro de ${turns}`, turns * 0.8);
    if (this.grab > 0.15) this.combo.add('Agarre', 80 + this.grab * 250);
    this.flip = null;
    this.spin = this.grab = 0;
    return true;
  }

  private land(fall: number) {
    const flat = Math.hypot(this.vel.x, this.vel.z), go = Math.atan2(this.vel.x, this.vel.z);
    let off = flat > 1 ? wrapAngle(this.yaw - go) : 0;
    if (Math.abs(off) > Math.PI / 2) off = wrapAngle(off + Math.PI); // de espaldas también vale
    if (Math.abs(off) > CROOKED && flat > 2.5) return this.bail('Has caído cruzado');
    if (!this.settle()) return this.bail('La tabla no había terminado de girar');
    if (fall > 13) return this.bail('Demasiada altura');
    this.state = 'roll';
    if (flat > 1) this.yaw = go;
    this.speedNow = flat * Math.cos(off);
    this.yawRate = 0;
    this.events.land = fall;
  }

  private lock(e: Edge, t: number, along: number) {
    if (!this.settle()) return this.bail('La tabla no había terminado de girar');
    this.state = 'grind';
    this.edge = { e, t, dir: along > 0 ? 1 : -1 };
    this.speedNow = Math.max(3, Math.abs(along));
    this.balance = this.wobble = 0;
    this.combo.add(e.up > 0.5 ? 'Por el pretil' : 'Por el bordillo', e.up > 0.5 ? 250 : 100);
  }

  private slide(dt: number, i: SkateInput) {
    const g = this.edge!, { e } = g, l = Math.hypot(e.bx - e.ax, e.bz - e.az) || 1, ux = ((e.bx - e.ax) / l) * g.dir, uz = ((e.bz - e.az) / l) * g.dir;
    this.speedNow = Math.max(0, this.speedNow - 0.5 * dt);
    g.t += (g.dir * this.speedNow * dt) / l;
    const t = Math.max(0, Math.min(1, g.t)), p = this.pos;
    p.x = e.ax + (e.bx - e.ax) * t;
    p.z = e.az + (e.bz - e.az) * t;
    p.y = topOf(e, p.x, p.z, p.y);
    this.vel.set(ux * this.speedNow, 0, uz * this.speedNow);
    this.yaw = wrapAngle(this.yaw + wrapAngle(Math.atan2(ux, uz) - this.yaw) * Math.min(1, dt * 14));
    this.yawRate = 0;
    this.events.grind = true;
    this.combo.extend(e.up > 0.5 ? 'Por el pretil' : 'Por el bordillo', dt * (e.up > 0.5 ? 220 : 120));
    if (this.tip(dt, i.x, 0.8)) return this.bail('Has perdido el equilibrio');
    if (g.t > 0 && g.t < 1 && this.speedNow > 0.8) return;
    // se acaba el tramo: sigue por el siguiente si continúa en la misma dirección
    const next = this.speedNow > 0.8 ? this.edges.nearest(p.x + ux * 0.15, p.z + uz * 0.15, p.y, 0.5, e) : null;
    if (next) {
      const n = next.e, nl = Math.hypot(n.bx - n.ax, n.bz - n.az) || 1, c = ((n.bx - n.ax) * ux + (n.bz - n.az) * uz) / nl;
      if (Math.abs(c) > 0.8) { this.edge = { e: n, t: next.t, dir: c > 0 ? 1 : -1 }; return; }
    }
    this.leave();
    this.state = 'air';
    this.takeOff();
    this.vel.y = 1.6;
  }

  private leave() { this.edge = null; this.balance = 0; this.cool = 0.25; }

  /** Equilibrio inestable: cae cada vez más deprisa hacia un lado y se corrige con la dirección contraria. */
  private tip(dt: number, fix: number, gust: number) {
    this.wobble += ((this.rnd() - 0.5) * 34 * gust - this.wobble * 2) * dt;
    this.balance += (this.balance * 1.5 + this.wobble + fix * 2.6) * dt;
    return Math.abs(this.balance) > 1;
  }

  /** Paredes y vehículos: un roce frena y desvía; un golpe fuerte tira. */
  private hit(collider: Collider, obstacles: readonly Obstacle[]) {
    const p = this.pos, v = this.vel, c = { nx: 0, nz: 0, depth: 0 };
    let force = 0;
    const stop = (nx: number, nz: number, wx = 0, wz = 0) => {
      const vn = (v.x - wx) * nx + (v.z - wz) * nz;
      if (vn >= 0) return;
      force = Math.max(force, -vn);
      v.x -= vn * nx; v.z -= vn * nz;
    };
    if (collider.resolve(p, RADIUS, p.y + 0.15, p.y + HEIGHT)) stop(collider.contact.nx, collider.contact.nz);
    for (const o of obstacles) {
      const s = nearestOnSpine(p, o);
      if (pushOut(p, s, s.r + RADIUS, c)) stop(c.nx, c.nz, o.vx ?? Math.sin(o.yaw) * o.v, o.vz ?? Math.cos(o.yaw) * o.v);
    }
    if (force === 0) return false;
    if (force > SLAM) { this.bail('¡Menudo golpe!'); return true; }
    if (this.state === 'roll') {
      const flat = Math.hypot(v.x, v.z);
      if (flat > 0.5 && this.speedNow > 0) this.yaw = Math.atan2(v.x, v.z);
      this.speedNow = Math.min(Math.abs(this.speedNow), flat) * Math.sign(this.speedNow || 1);
    }
    return false;
  }

  private lie(dt: number, collider: Collider) {
    const p = this.pos, v = this.vel;
    v.y -= G * dt;
    const k = Math.exp(-dt * 2.5);
    v.x *= k; v.z *= k;
    p.addScaledVector(v, dt);
    collider.resolve(p, RADIUS, p.y + 0.15, p.y + HEIGHT);
    const floor = surfaceAt(p.x, p.z, p.y + STEP_UP);
    if (p.y < floor) { p.y = floor; v.y = 0; }
    this.downFor -= dt;
    if (this.downFor > 0) return;
    this.state = 'roll';
    this.speedNow = this.yawRate = 0;
    v.set(0, 0, 0);
    this.held.ollie = true;
    this.charge = 0;
  }

  /** Coloca la tabla y la postura del personaje. */
  pose(dt: number, player: Player, pushing: boolean) {
    const b = player.rig.bones, p = this.pos, ease = (k: number) => 1 - Math.exp(-dt * k), air = this.state === 'air', down = this.state === 'down';
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const slope = this.state === 'roll' ? Math.atan2(surfaceAt(p.x + fx * 0.4, p.z + fz * 0.4, p.y + STEP_UP) - surfaceAt(p.x - fx * 0.4, p.z - fz * 0.4, p.y + STEP_UP), 0.8) : 0;
    const lean = -this.yawRate * (air ? 0 : 0.09) + (this.state === 'grind' ? this.balance * 0.25 : 0);
    const nose = -slope - (this.manual ? 0.24 + this.balance * 0.12 : 0) - (air ? Math.max(-0.2, Math.min(0.35, this.vel.y * 0.09)) : 0);
    this.board.position.copy(p);
    this.board.rotation.set(nose, this.yaw, lean, 'YXZ');
    // la pirueta gira la tabla bajo los pies
    const f = this.flip, turn = f ? f.t * Math.PI * 2 : 0;
    this.deck.position.y = DECK + (f && f.t < 1 ? Math.sin(f.t * Math.PI) * 0.12 : 0);
    this.deck.rotation.set(0, f && (f.kind === 'right' || f.kind === 'back') ? turn : 0, f && f.kind !== 'right' ? turn * (f.kind === 'left' ? -1 : 1) : 0, 'YXZ');
    if (down) { this.board.position.x -= fx * 0.7; this.board.position.z -= fz * 0.7; this.deck.rotation.z = Math.PI * Math.min(1, (DOWN - this.downFor) * 3); this.deck.position.y = 0.12; }

    // de lado sobre la tabla, con el pie izquierdo delante; al remar el cuerpo se gira hacia la marcha
    const rowing = pushing && this.state === 'roll' && !this.manual && this.charge === 0 && this.speedNow < TOP * 0.9;
    if (rowing) this.stride = (this.stride + dt * 1.15) % 1; else this.stride = 0;
    const kick = rowing ? Math.sin(Math.min(1, this.stride / 0.6) * Math.PI) : 0;
    const wantCrouch = down ? 0.2 : air ? (this.grab > 0.1 ? 1.1 : 0.35 + Math.max(0, this.vel.y) * 0.08) : 0.28 + (this.charge / CHARGE) * 0.65 + (this.manual || this.state === 'grind' ? 0.25 : 0);
    this.crouch += (wantCrouch - this.crouch) * ease(air ? 16 : 11);
    const c = this.crouch, fall = down ? Math.min(1, (DOWN - this.downFor) * 4) * Math.min(1, this.downFor * 3) : 0;
    player.yaw = this.yaw;
    player.root.position.set(p.x, p.y, p.z);
    player.root.rotation.set(-fall * 1.45, this.yaw - (Math.PI / 2) * (1 - kick * 0.75), lean * 0.8, 'YXZ');
    // lo que baja la cadera al doblar las rodillas (muslo y pierna miden casi lo mismo)
    player.rig.mesh.position.set(0, DECK + 0.03 - 0.86 * (1 - Math.cos(c * 0.9)) - 0.04 + fall * 0.12, -0.04);
    const wide = 0.24;
    b.hips.rotation.set(0, 0, 0);
    b.thighL.rotation.set(-c * 0.9, 0, wide);
    b.thighR.rotation.set(-c * 0.9 + kick * (Math.cos(this.stride * Math.PI * 2) * 0.9), 0, -wide * (1 - kick * 0.8));
    b.shinL.rotation.x = c * 1.8;
    b.shinR.rotation.x = c * 1.8 * (1 - kick * 0.6);
    b.footL.rotation.set(-c * 0.9, 0, -wide * 0.8);
    b.footR.rotation.set(-c * 0.9, 0, wide * 0.8);
    const sway = Math.sin(this.time * 2.1) * 0.05, bal = this.balance * 0.7, up = air || this.manual || this.state === 'grind' ? 1 : 0.35;
    b.chest.rotation.set(c * 0.42, 0.35, -bal * 0.3);
    b.head.rotation.set(-c * 0.25, 0.95 * (1 - kick * 0.5), 0);
    b.armL.rotation.set(-0.15, 0, 0.35 + up * 0.75 + sway + bal);
    b.armR.rotation.set(-0.15, 0, -0.35 - up * 0.75 - sway + bal);
    b.foreL.rotation.x = b.foreR.rotation.x = -0.35;
    if (air && this.grab > 0.1) { b.armR.rotation.set(-0.7, 0, -0.1); b.foreR.rotation.x = -0.15; }
    if (fall) { b.armL.rotation.z += (1.3 - b.armL.rotation.z) * fall; b.armR.rotation.z += (-1.3 - b.armR.rotation.z) * fall; b.head.rotation.set(0.2 * fall, 0.95 * (1 - fall), 0); }
  }

  /** Deja la tabla y devuelve los huesos a su sitio: andando solo se mueven algunos ejes. */
  dismount(player: Player) {
    this.board.visible = false;
    for (const q of Object.values(player.rig.bones)) q.rotation.set(0, 0, 0);
    player.root.rotation.set(0, this.yaw, 0);
    player.rig.mesh.position.set(0, 0, 0);
  }
}

/** Tabla de arce con lija, ejes y ruedas, a tamaño real (80 × 20 cm). */
function boardMesh() {
  const g = new THREE.Group(), wood = new THREE.MeshLambertMaterial({ color: '#b5452b' }), grip = new THREE.MeshLambertMaterial({ color: '#23211f' });
  const metal = new THREE.MeshLambertMaterial({ color: '#a9abb0' }), rubber = new THREE.MeshLambertMaterial({ color: '#efe6d2' });
  const shape = new THREE.Shape(), w = 0.1, l = 0.3;
  shape.moveTo(-w, -l).lineTo(-w, l).absarc(0, l, w, Math.PI, 0, true).lineTo(w, -l).absarc(0, -l, w, 0, Math.PI, true);
  const plank = (thick: number, y: number, m: THREE.Material) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2), a = geo.attributes.position;
    // punta y cola levantadas
    for (let i = 0; i < a.count; i++) a.setY(i, a.getY(i) + y + Math.max(0, Math.abs(a.getZ(i)) - 0.27) * 0.42);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = true;
    g.add(mesh);
  };
  plank(0.012, -0.012, wood);
  plank(0.002, 0, grip);
  for (const z of [-0.2, 0.2]) {
    const axle = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.03, 0.035), metal);
    axle.position.set(0, -0.045, z);
    g.add(axle);
    for (const x of [-0.085, 0.085]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.034, 12).rotateZ(Math.PI / 2), rubber);
      wheel.position.set(x, -0.075, z);
      g.add(wheel);
    }
  }
  return g;
}
