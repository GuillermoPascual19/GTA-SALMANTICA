import * as THREE from 'three';
import { CAR_COLORS, carGeometry } from './models';
import type { Edge, Graph } from './network';
import { pitchAt, surfaceY } from './terrain';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const SPEED: Record<string, number> = { primary: 12.5, secondary: 11, tertiary: 10, trunk: 14, motorway: 16, residential: 7.5, unclassified: 7.5 };

interface Car {
  e: Edge;
  t: number;
  v: number;
  yaw: number;
  x: number;
  z: number;
  len: number;
}

/** Tráfico: coches que recorren la red real respetando los sentidos únicos de OSM. */
export class Traffic {
  readonly mesh: THREE.InstancedMesh;
  private cars: Car[] = [];
  private rnd = rng(42);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private col = new THREE.Color();

  constructor(private g: Graph, count: number) {
    this.mesh = new THREE.InstancedMesh(carGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, count));
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const col = this.col;
    const edges = g.randomEdges(count, this.rnd);
    edges.forEach((e, i) => {
      this.cars.push({ e, t: this.rnd() * e.len, v: 0, yaw: 0, x: 0, z: 0, len: 0.9 + this.rnd() * 0.2 });
      this.mesh.setColorAt(i, col.set(CAR_COLORS[Math.floor(this.rnd() * CAR_COLORS.length)]));
    });
    this.mesh.count = this.cars.length;
  }

  get count() { return this.cars.length; }

  /** `player` es el jugador (a pie o en su coche) y `parked`, su coche aparcado si lo hay. */
  update(dt: number, player: THREE.Vector3, parked?: THREE.Vector3 | null) {
    const cars = this.cars;
    for (const c of cars) this.place(c);
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      let target = SPEED[c.e.kind] ?? 8;
      // frena si hay un coche o el jugador delante
      const blocked = (ox: number, oz: number, dist: number, lat: number) => {
        const dx = ox - c.x, dz = oz - c.z;
        const ahead = dx * fx + dz * fz;
        const side = Math.abs(dx * fz - dz * fx);
        return ahead > 0 && ahead < dist && side < lat;
      };
      if (blocked(player.x, player.z, 9, 1.8) || (parked && blocked(parked.x, parked.z, 8, 1.9))) target = 0;
      else for (let j = 0; j < cars.length; j++) {
        if (j === i) continue;
        const o = cars[j];
        if (blocked(o.x, o.z, 7.5, 1.4)) { target = 0; break; }
      }
      // reduce en curvas cerradas al final del tramo
      if (c.e.len - c.t < 6) target = Math.min(target, 5);
      c.v += Math.sign(target - c.v) * Math.min(Math.abs(target - c.v), (target < c.v ? 9 : 3) * dt);
      c.t += c.v * dt;
      while (c.t >= c.e.len) {
        const n = this.g.next(c.e, this.rnd());
        if (!n) { this.respawn(c); break; }
        c.t -= c.e.len;
        c.e = n;
      }
      this.place(c, dt);
      this.e.set(pitchAt(c.x, c.z, c.yaw, 3.6), c.yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.p.set(c.x, surfaceY(c.x, c.z), c.z);
      this.s.set(1, 1, c.len);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private place(c: Car, dt = 0) {
    const a = this.g.nodes[c.e.from], b = this.g.nodes[c.e.to];
    const k = Math.min(1, c.t / c.e.len);
    const dx = (b.x - a.x) / c.e.len, dz = (b.z - a.z) / c.e.len;
    // carril derecho en calles de doble sentido
    const lane = c.e.oneway ? 0 : Math.min(c.e.w / 4, 1.9);
    c.x = a.x + (b.x - a.x) * k - dz * lane;
    c.z = a.z + (b.z - a.z) * k + dx * lane;
    const yaw = Math.atan2(dx, dz);
    if (dt === 0) { c.yaw = yaw; return; }
    let d = yaw - c.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    c.yaw += d * Math.min(1, dt * 8);
  }

  private respawn(c: Car) {
    const [e] = this.g.randomEdges(1, this.rnd);
    if (!e) return;
    c.e = e;
    c.t = 0;
    c.v = 0;
  }

  /** Coches cerca de un punto (para que el jugador no los atraviese). */
  near(x: number, z: number, r: number) {
    return this.cars.filter((c) => Math.abs(c.x - x) < r && Math.abs(c.z - z) < r);
  }

  /**
   * El jugador se sube al coche más cercano (a menos de `r` m): devuelve su posición, orientación y color,
   * y ese coche del tráfico reaparece en otro punto de la red para que no haya dos iguales.
   */
  takeNearest(x: number, z: number, r: number): { x: number; z: number; yaw: number; color: string } | null {
    let best = -1, bestD = r * r;
    this.cars.forEach((c, i) => {
      const d = (c.x - x) ** 2 + (c.z - z) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best < 0) return null;
    const c = this.cars[best];
    const out = { x: c.x, z: c.z, yaw: c.yaw, color: '#ffffff' };
    if (this.mesh.instanceColor) out.color = '#' + this.mesh.getColorAt(best, this.col).getHexString();
    this.respawn(c);
    return out;
  }
}

// Los peatones viven en people.ts; se reexportan aquí para no tocar quien ya los importa.
export { Crowd } from './people';
