import * as THREE from 'three';
import type { Obstacle } from './physics';
import { SpatialGrid } from './spatialGrid';

interface Prop { im: THREE.InstancedMesh; i: number; x: number; z: number }
interface Fallen { p: Prop; base: THREE.Matrix4; axis: THREE.Vector3; angle: number; w: number }
const FLAT = Math.PI / 2 - 0.04, BACK = 170; // m a los que se vuelven a levantar

/** Mobiliario que nota el coche: los árboles aguantan y las farolas se tumban. */
export class Props {
  private readonly trees = new SpatialGrid<Prop>(12);
  private readonly lamps = new SpatialGrid<Prop>(12);
  private readonly fallen = new Map<Prop, Fallen>();
  private readonly m = new THREE.Matrix4();
  private readonly r = new THREE.Matrix4();

  constructor(group: THREE.Object3D) {
    group.traverse((o) => {
      if (!(o instanceof THREE.InstancedMesh) || (o.name !== 'trees' && o.name !== 'lamps')) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, this.m);
        const x = this.m.elements[12], z = this.m.elements[14];
        (o.name === 'trees' ? this.trees : this.lamps).addSegment({ ax: x, az: z, bx: x, bz: z }, { im: o, i, x, z }, 6);
      }
    });
  }

  /** Troncos cerca de un punto. */
  near(x: number, z: number): Obstacle[] {
    return (this.trees.near(x, z) ?? []).filter((p) => Math.abs(p.x - x) < 8 && Math.abs(p.z - z) < 8).map((p) => ({ x: p.x, z: p.z, yaw: 0, v: 0, half: 0.24, wide: 0.24 }));
  }

  /** Tumba las farolas que toca un coche en marcha. Devuelve cuántas. */
  knock(car: { x: number; z: number; yaw: number; vx: number; vz: number; half: number; wide: number }): number {
    const v = Math.hypot(car.vx, car.vz);
    if (v < 3) return 0;
    let n = 0;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    for (const p of this.lamps.near(car.x, car.z) ?? []) {
      const dx = p.x - car.x, dz = p.z - car.z;
      if (Math.abs(dx * fx + dz * fz) > car.half + 0.25 || Math.abs(dx * fz - dz * fx) > car.wide + 0.2 || this.fallen.has(p)) continue;
      const base = new THREE.Matrix4();
      p.im.getMatrixAt(p.i, base);
      // cae hacia donde iba el coche
      this.fallen.set(p, { p, base, axis: new THREE.Vector3(car.vz / v, 0, -car.vx / v), angle: 0, w: 0.6 + v * 0.07 });
      n++;
    }
    return n;
  }

  update(dt: number, x: number, z: number) {
    for (const f of this.fallen.values()) {
      const far = Math.hypot(f.p.x - x, f.p.z - z) > BACK;
      if (!far && f.w === 0) continue;
      f.w += Math.sin(f.angle) * 6 * dt;
      f.angle += f.w * dt;
      if (f.angle >= FLAT) { f.angle = FLAT; f.w = f.w > 1.2 ? -f.w * 0.22 : 0; }
      if (far) { f.angle = 0; this.fallen.delete(f.p); }
      const e = f.base.elements;
      this.r.makeRotationAxis(f.axis, f.angle);
      this.m.copy(f.base).setPosition(0, 0, 0).premultiply(this.r).setPosition(e[12], e[13], e[14]);
      f.p.im.setMatrixAt(f.p.i, this.m);
      f.p.im.instanceMatrix.needsUpdate = true;
    }
  }
}
