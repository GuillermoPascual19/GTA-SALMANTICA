import * as THREE from 'three';
import { polygonize, type Field } from './human';
import { surfaceY } from './terrain';
import type { Sight } from './sight';
import type { City } from './types';
import { placeOf } from './missions';

/** Dónde hay una rana dorada: monumentos y rincones de la ciudad. */
export const FROG_PLACES: readonly [name: string, at: RegExp][] = [
  ['Plaza Mayor', /^plaza mayor$/i], ['Casa de las Conchas', /^casa de las conchas$/i], ['La Clerecía', /^la clerecía$/i],
  ['Fachada de la Universidad', /^rana de la universidad$/i], ['Catedral Nueva', /^catedral nueva/i], ['Catedral Vieja', /^catedral vieja$/i],
  ['Huerto de Calixto y Melibea', /calixto/i], ['Puente Romano', /^puente romano$/i], ['Cueva de Salamanca', /^cueva de salamanca$/i],
  ['Casa Lis', /casa lis/i], ['Convento de San Esteban', /convento de san esteban/i], ['Torre del Clavero', /^torre del clavero$/i],
  ['Casa de las Muertes', /^casa de las muertes$/i], ['Palacio de Monterrey', /^palacio de monterrey$/i], ['Cerro de San Vicente', /^mirador del cerro de san vicente$/i],
  ['Iglesia de San Marcos', /^iglesia de san marcos$/i], ['Palacio de Anaya', /anaya/i], ['Iglesia de La Purísima', /^iglesia de la purísima$/i],
  ['Parque de la Alamedilla', /alamedilla/i], ['Campo de San Francisco', /campo de san francisco/i],
];

const ell = (c: number[], r: number[]): Field => (x, y, z) => { const k = Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]); return (k - 1) * Math.min(r[0], r[1], r[2]); };
const join = (k: number, ...f: Field[]): Field => (x, y, z) => f.reduce((d, g) => { const e = g(x, y, z), h = Math.max(k - Math.abs(d - e), 0) / k; return Math.min(d, e) - (h * h * k) / 4; }, 1e3);
const twin = (f: Field): Field => (x, y, z) => f(Math.abs(x), y, z);

/** Rana sentada, como la de la fachada. */
function frogGeometry() {
  const f = join(0.05,
    ell([0, 0.2, -0.04], [0.15, 0.13, 0.2]), ell([0, 0.29, 0.13], [0.125, 0.085, 0.12]),
    twin(ell([0.07, 0.38, 0.12], [0.042, 0.045, 0.042])), twin(ell([0.15, 0.13, -0.1], [0.07, 0.1, 0.13])),
    twin(ell([0.18, 0.03, 0.0], [0.05, 0.03, 0.13])), twin(ell([0.11, 0.1, 0.16], [0.035, 0.11, 0.035])), twin(ell([0.13, 0.02, 0.21], [0.055, 0.022, 0.06])));
  const m = polygonize(f, [-0.3, -0.03, -0.32], [0.3, 0.48, 0.34], 0.02), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  g.setIndex(m.idx);
  return g;
}

/** Una rana mide medio metro: más lejos no llega a dos píxeles (m). */
const SEEN = 250;

export interface Frog { id: string; x: number; z: number }

/** Ranas doradas escondidas por la ciudad. */
export class Frogs {
  readonly mesh: THREE.InstancedMesh;
  readonly all: Frog[] = [];
  private readonly m = new THREE.Matrix4();
  private time = 0;

  constructor(city: City, free: (x: number, z: number) => { x: number; z: number } | null, private readonly found: ReadonlySet<string>) {
    for (const [id, re] of FROG_PLACES) {
      const at = placeOf(city, re), p = at && free(at[0], at[1]);
      if (p && !this.all.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < 12)) this.all.push({ id, x: p.x, z: p.z });
    }
    this.mesh = new THREE.InstancedMesh(frogGeometry(), new THREE.MeshStandardMaterial({ color: '#f2b52c', emissive: '#8a5a08', roughness: 0.3, metalness: 0.35 }), Math.max(1, this.all.length));
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  get left() { return this.all.filter((f) => !this.found.has(f.id)); }

  /** Las gira y devuelve la que se acaba de tocar, si hay alguna. */
  update(dt: number, x: number, z: number, sight?: Sight): Frog | null {
    this.time += dt;
    const left = this.left;
    let n = 0;
    left.forEach((f, i) => {
      const y = surfaceY(f.x, f.z);
      if (Math.hypot(f.x - x, f.z - z) > SEEN || !(sight?.spot(f.x, y, f.z, 1.3, 2.5) ?? true)) return;
      this.m.makeRotationY(this.time * 1.4 + i).setPosition(f.x, y + 0.55 + Math.sin(this.time * 2 + i) * 0.08, f.z);
      this.mesh.setMatrixAt(n++, this.m);
    });
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    return left.find((f) => Math.hypot(f.x - x, f.z - z) < 1.8) ?? null;
  }
}
