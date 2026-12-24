import * as THREE from 'three';
import type { Graph } from './network';
import { wrapAngle, type Collider, type Obstacle } from './physics';
import type { SpawnFinder } from './spawn';
import { CARS } from './models';
import { surfaceAt, waterLevel } from './terrain';
import { PlayerCar } from './vehicle';

interface Unit {
  car: PlayerCar;
  route: number[];
  think: number; // segundos hasta recalcular la ruta
  stuck: number;
  reverse: number;
  lights: THREE.Mesh[];
}

/** Coches de la Policía Local que persiguen al jugador con la misma física que el suyo. */
export class Police {
  readonly group = new THREE.Group();
  private units: Unit[] = [];
  private wait = 0;
  private time = 0;

  constructor(private readonly g: Graph, private readonly finder: SpawnFinder, private readonly maxSpeed: number) {}

  get cars(): readonly PlayerCar[] { return this.units.map((u) => u.car); }
  get obstacles(): Obstacle[] { return this.units.map((u) => u.car.obstacle); }

  /** Cuántos hacen falta según las estrellas. */
  static wanted(stars: number) { return stars <= 0 ? 0 : Math.min(4, stars + (stars > 2 ? 1 : 0)); }

  private spawn(target: THREE.Vector3) {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, d = 85 + Math.random() * 60;
      const p = this.finder.forDrive(target.x + Math.sin(a) * d, target.z + Math.cos(a) * d, 60);
      if (!p || Math.hypot(p.x - target.x, p.z - target.z) < 60) continue;
      const car = new PlayerCar(this.maxSpeed);
      car.place(p.x, p.z, p.yaw, '#f6f6f4', 'policia');
      const c = CARS.policia, z = c.L / 2 - c.r0 - 0.45, lights = [-1, 1].map((s) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.27).translate(s * 0.38, c.H + 0.075, z), new THREE.MeshBasicMaterial({ toneMapped: false }));
        car.body.add(m);
        return m;
      });
      this.group.add(car.mesh);
      this.units.push({ car, route: [], think: 0, stuck: 0, reverse: 0, lights });
      return;
    }
  }

  private remove(u: Unit) {
    this.group.remove(u.car.mesh);
    for (const l of u.lights) { l.geometry.dispose(); (l.material as THREE.Material).dispose(); }
    this.units.splice(this.units.indexOf(u), 1);
  }

  clear() { while (this.units.length) this.remove(this.units[0]); }

  /** `still`: va a pie o está parado (se le rodea en vez de embestirle). `others(x, z)`: tráfico, aparcados y el coche del jugador cerca de un punto. */
  update(dt: number, stars: number, target: THREE.Vector3, still: boolean, collider: Collider, others: (x: number, z: number) => Obstacle[]) {
    this.time += dt;
    this.wait -= dt;
    const need = Police.wanted(stars);
    if (this.units.length < need && this.wait <= 0) { this.spawn(target); this.wait = 2.5; }
    for (const u of this.units.slice()) {
      const d = Math.hypot(u.car.pos.x - target.x, u.car.pos.z - target.z);
      // sobran o se han quedado muy atrás: se retiran cuando no se les ve
      if ((this.units.length > need && d > 70) || d > 320) { this.remove(u); continue; }
      if (u.car.drowned) { this.remove(u); continue; }
      this.drive(dt, u, stars > 0 ? target : null, d, still, collider, others);
      const on = stars > 0, blink = Math.floor(this.time * 7) % 2;
      u.lights.forEach((l, i) => (l.material as THREE.MeshBasicMaterial).color.set(on && blink === i ? '#4b86ff' : '#0d2a6e'));
    }
  }

  private drive(dt: number, u: Unit, target: THREE.Vector3 | null, d: number, still: boolean, collider: Collider, others: (x: number, z: number) => Obstacle[]) {
    const { car } = u, around = others(car.pos.x, car.pos.z).concat(this.units.filter((o) => o !== u).map((o) => o.car.obstacle));
    if (!target) return car.update(dt, { throttle: 0, steer: 0, handbrake: Math.abs(car.speed) < 4 }, collider, around);
    u.think -= dt;
    if (u.think <= 0) {
      u.think = 1.2 + Math.random() * 0.5;
      const a = this.g.nearestEdge(car.pos.x, car.pos.z), b = this.g.nearestEdge(target.x, target.z);
      u.route = a && b ? this.g.route(Math.cos(Math.atan2(this.g.nodes[a.e.to].x - car.pos.x, this.g.nodes[a.e.to].z - car.pos.z) - car.yaw) > 0 ? a.e.to : a.e.from, b.e.to) : [];
    }
    // de cerca va directo; de lejos, por las calles
    let tx = target.x, tz = target.z;
    const direct = d < 28 || (u.route.length < 2 && d < 90);
    if (!direct) {
      while (u.route.length > 1 && Math.hypot(this.g.nodes[u.route[0]].x - car.pos.x, this.g.nodes[u.route[0]].z - car.pos.z) < 7 + Math.abs(car.speed) * 0.35) u.route.shift();
      const n = this.g.nodes[u.route[0]];
      if (n) { tx = n.x; tz = n.z; }
    }
    const err = wrapAngle(Math.atan2(tx - car.pos.x, tz - car.pos.z) - car.yaw);
    // cuánto se puede correr: según lo cerrada que sea la próxima esquina
    let limit = 24;
    if (!direct && u.route.length > 1) {
      const a = this.g.nodes[u.route[0]], b = this.g.nodes[u.route[1]];
      const bend = Math.abs(wrapAngle(Math.atan2(b.x - a.x, b.z - a.z) - Math.atan2(a.x - car.pos.x, a.z - car.pos.z)));
      const corner = bend > 1 ? 6 : bend > 0.5 ? 9 : bend > 0.25 ? 14 : 24;
      limit = Math.hypot(corner, Math.sqrt(2 * 7 * Math.max(0, Math.hypot(a.x - car.pos.x, a.z - car.pos.z) - 8)));
    }
    let steer = Math.max(-1, Math.min(1, -err * 1.8)), throttle = 1;
    const v = car.speed, turn = Math.abs(err);
    if (turn > 0.5 && v > 7) throttle = -0.7;
    else if (turn > 0.9 && v > 4.5) throttle = 0;
    if (v > limit + 1.5) throttle = -0.8; else if (v > limit) throttle = Math.min(throttle, 0);
    // al llegar se para al lado, sin embestir a quien va a pie o ya ha parado
    if (d < (still ? 7.5 + v * 0.9 : 5)) throttle = v > 1 ? -1 : 0;
    // no se tira al agua detrás de nadie: frena en la orilla y espera
    const look = 5 + v * 1.1, ax = car.pos.x + Math.sin(car.yaw) * look, az = car.pos.z + Math.cos(car.yaw) * look;
    if (waterLevel(ax, az) - surfaceAt(ax, az, car.pos.y + 1.5) > 0.3) throttle = v > 1 ? -1 : 0;
    u.stuck = throttle > 0 && Math.abs(v) < 0.8 ? u.stuck + dt : 0;
    if (u.stuck > 1.4) { u.stuck = 0; u.reverse = 1.3; }
    if (u.reverse > 0) { u.reverse -= dt; throttle = -1; steer = -steer; }
    car.update(dt, { throttle, steer, handbrake: false }, collider, around);
  }
}
