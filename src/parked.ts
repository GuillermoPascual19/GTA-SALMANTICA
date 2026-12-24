import * as THREE from 'three';
import { CARS, CAR_MODELS, carGeometry, carMaterial, farCarGeometry, pickCar, type CarModel } from './models';
import { parkingSpots } from './markings';
import { nearestOnSpine, type Collider, type Obstacle } from './physics';
import { massOf, slide, strike, type Loose } from './shove';
import { pitchAt, surfaceY } from './terrain';
import type { City } from './types';

interface Spot { x: number; z: number; yaw: number; model: CarModel; color: string; loose?: Loose; im?: THREE.InstancedMesh; i?: number }
/** Hasta dónde se dibujan, desde dónde van con todo el detalle y cada cuánto se rehace el reparto (m). */
const FAR = 260, NEAR = 45, REFRESH = 6;

/** Coches aparcados en las plazas reales de OSM: se dibujan los cercanos, chocan y se pueden coger. */
export class ParkedCars {
  readonly group = new THREE.Group();
  private spots: Spot[] = [];
  private around: Spot[] = [];
  private readonly moving = new Set<Spot>();
  private readonly at = new THREE.Vector2(Infinity, 0);
  private readonly meshes = new Map<string, THREE.InstancedMesh>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly col = new THREE.Color();

  constructor(city: City, occupancy = 0.72) {
    let seed = 97;
    const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (const s of parkingSpots(city)) {
      if (r() > occupancy) continue;
      const model = pickCar(r(), 'parked'), c = CARS[model].colors, slide = (r() - 0.5) * 0.5;
      this.spots.push({
        x: s.x + Math.sin(s.yaw) * slide, z: s.z + Math.cos(s.yaw) * slide, yaw: s.yaw + (r() - 0.5) * 0.05, model, color: c[Math.floor(r() * c.length)],
      });
    }
    const mat = carMaterial();
    for (const model of CAR_MODELS) {
      const n = this.spots.filter((s) => s.model === model).length;
      if (!n) continue;
      for (const near of [true, false]) {
        const im = new THREE.InstancedMesh(near ? carGeometry(model) : farCarGeometry(model), mat, Math.min(n, near ? 150 : 700));
        im.setColorAt(0, this.col.set('#ffffff'));
        im.castShadow = true;
        im.frustumCulled = false;
        im.count = 0;
        im.name = `parked-${model}-${near ? 'cerca' : 'lejos'}`;
        this.meshes.set(`${model}|${near}`, im);
        this.group.add(im);
      }
    }
  }

  get count() { return this.spots.length; }

  /** Mueve los que han recibido un golpe. `others`: vehículos cerca de un punto. */
  slide(dt: number, collider: Collider, others: (x: number, z: number) => Obstacle[]) {
    for (const s of this.moving) {
      const b = s.loose!;
      slide(b, dt, collider, others(b.x, b.z).filter((o) => o.ref !== s));
      s.x = b.x; s.z = b.z; s.yaw = b.yaw;
      if (b.rest > 0.5) { this.moving.delete(s); s.loose = undefined; }
      if (!s.im) continue;
      s.im.setMatrixAt(s.i!, this.matrix(s));
      s.im.instanceMatrix.needsUpdate = true;
    }
  }

  private matrix(s: Spot) {
    this.q.setFromEuler(this.e.set(pitchAt(s.x, s.z, s.yaw, CARS[s.model].wb), s.yaw, 0));
    return this.m.compose(this.p.set(s.x, surfaceY(s.x, s.z), s.z), this.q, this.one);
  }

  /** Rehace lo que se dibuja cuando el jugador se ha movido unos metros. */
  update(x: number, z: number) {
    if ((x - this.at.x) ** 2 + (z - this.at.y) ** 2 < REFRESH * REFRESH) return;
    this.at.set(x, z);
    this.around = [];
    for (const im of this.meshes.values()) im.count = 0;
    for (const s of this.spots) {
      s.im = undefined;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d > FAR) continue;
      if (d < 40) this.around.push(s);
      const im = this.meshes.get(`${s.model}|${d < NEAR}`)!;
      if (im.count >= im.instanceMatrix.count) continue;
      const i = im.count++;
      s.im = im;
      s.i = i;
      im.setMatrixAt(i, this.matrix(s));
      im.setColorAt(i, this.col.set(s.color));
    }
    for (const im of this.meshes.values()) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  /** Los que hay a menos de `r` m (de los cercanos al jugador), como obstáculos. */
  near(x: number, z: number, r: number): Obstacle[] {
    return this.around.filter((s) => Math.abs(s.x - x) < r && Math.abs(s.z - z) < r)
      .map((s) => {
        const half = CARS[s.model].L / 2, wide = CARS[s.model].W / 2, mass = massOf(CARS[s.model]);
        return {
          x: s.x, z: s.z, yaw: s.yaw, v: 0, half, wide, mass, ref: s, vx: s.loose?.vx ?? 0, vz: s.loose?.vz ?? 0,
          push: (jx: number, jz: number, x: number, z: number) => {
            if (!s.loose && Math.hypot(jx, jz) < 0.4 * mass) return; // un roce no lo mueve
            s.loose ??= { x: s.x, z: s.z, yaw: s.yaw, vx: 0, vz: 0, w: 0, half, wide, mass, rest: 0 };
            this.moving.add(s);
            strike(s.loose, jx, jz, x, z);
          },
        };
      });
  }

  /** El jugador coge el aparcado más cercano: deja la plaza libre. */
  takeNearest(x: number, z: number, r: number): { x: number; z: number; yaw: number; color: string; model: CarModel } | null {
    let best: Spot | null = null, bestD = r;
    for (const s of this.around) {
      const k = nearestOnSpine({ x, z }, { ...s, v: 0, half: CARS[s.model].L / 2, wide: 0.9 }), d = Math.hypot(k.x - x, k.z - z);
      if (d < bestD) { bestD = d; best = s; }
    }
    if (!best) return null;
    this.spots.splice(this.spots.indexOf(best), 1);
    this.moving.delete(best);
    this.at.x = Infinity;
    this.update(x, z);
    return best;
  }
}
