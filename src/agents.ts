import * as THREE from 'three';
import { mergeColored } from './city';
import type { Edge, Graph } from './network';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const CAR_COLORS = ['#c9372c', '#f2f0ea', '#1f2a44', '#8d9399', '#2b2b2b', '#d9a227', '#3f6b4f', '#5b7fa6', '#e8e4da', '#7a2430'];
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
  private up = new THREE.Vector3(0, 1, 0);
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);

  constructor(private g: Graph, count: number) {
    const body = new THREE.BoxGeometry(1.8, 0.62, 4.2).translate(0, 0.62, 0);
    const hood = new THREE.BoxGeometry(1.76, 0.2, 1.1).translate(0, 0.98, 1.45);
    const cabin = new THREE.BoxGeometry(1.6, 0.62, 2.0).translate(0, 1.24, -0.25);
    const glass = new THREE.BoxGeometry(1.64, 0.46, 1.9).translate(0, 1.27, -0.25);
    const wheel = (x: number, z: number) => new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10).rotateZ(Math.PI / 2).translate(x, 0.34, z);
    const light = (x: number, z: number, c: string): [THREE.BufferGeometry, string] => [new THREE.BoxGeometry(0.36, 0.14, 0.05).translate(x, 0.78, z), c];
    const geo = mergeColored([
      [body, '#ffffff'], [hood, '#ffffff'], [cabin, '#ffffff'], [glass, '#2a3440'],
      [wheel(0.85, 1.35), '#151515'], [wheel(-0.85, 1.35), '#151515'], [wheel(0.85, -1.35), '#151515'], [wheel(-0.85, -1.35), '#151515'],
      light(0.6, 2.11, '#fff6d8'), light(-0.6, 2.11, '#fff6d8'), light(0.6, -2.11, '#ff3b2f'), light(-0.6, -2.11, '#ff3b2f'),
    ]);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, count));
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const col = new THREE.Color();
    const edges = g.randomEdges(count, this.rnd);
    edges.forEach((e, i) => {
      this.cars.push({ e, t: this.rnd() * e.len, v: 0, yaw: 0, x: 0, z: 0, len: 0.9 + this.rnd() * 0.2 });
      this.mesh.setColorAt(i, col.set(CAR_COLORS[Math.floor(this.rnd() * CAR_COLORS.length)]));
    });
    this.mesh.count = this.cars.length;
  }

  get count() { return this.cars.length; }

  update(dt: number, player: THREE.Vector3) {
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
      if (blocked(player.x, player.z, 9, 1.8)) target = 0;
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
      this.q.setFromAxisAngle(this.up, c.yaw);
      this.p.set(c.x, 0, c.z);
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
}

// Los peatones viven en people.ts; se reexportan aquí para no tocar quien ya los importa.
export { Crowd } from './people';
