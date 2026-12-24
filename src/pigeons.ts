import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaceY } from './terrain';

/** Plazas y parques con palomas. */
export const PIGEON_PLACES: readonly RegExp[] = [
  /^plaza mayor$/i, /^plaza de anaya$/i, /^plaza del corrillo$/i, /^plaza de los bandos$/i, /^plaza de la libertad$/i, /^plaza de monterrey$/i,
  /alamedilla/i, /campo de san francisco/i, /^plaza de san rom[aá]n$/i, /^plaza del concilio de trento$/i, /^plaza de santa eulalia$/i, /^plaza de espa[nñ]a$/i,
];

const PER_FLOCK = 14;
const SEEN = 130; // más lejos ni se mueven ni se dibujan
const BACK = 7; // segundos volando antes de querer bajar

interface Bird { hx: number; hz: number; x: number; y: number; z: number; yaw: number; turn: number; peck: number; flap: number; up: number; a: number; r: number; h: number }
interface Flock { x: number; z: number; flying: number; birds: Bird[] }
/** Alguien que puede espantarlas: posición y velocidad (m/s). */
export interface Scare { x: number; z: number; v: number }

/** Bandadas de palomas: picotean, se apartan de quien pasea y echan a volar si alguien llega deprisa. */
export class Pigeons {
  readonly group = new THREE.Group();
  readonly flocks: Flock[];
  private readonly body: THREE.InstancedMesh;
  private readonly wings: [THREE.InstancedMesh, THREE.InstancedMesh];
  private readonly m = new THREE.Matrix4();
  private readonly w = new THREE.Matrix4();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly fold = new THREE.Vector3(0.3, 1, 1.15);
  private readonly one = new THREE.Vector3(1, 1, 1);

  /** `free`: si en (x, z) se puede posar una paloma (no hay un edificio). */
  constructor(places: readonly (readonly [number, number])[], free: (x: number, z: number) => boolean, private readonly rnd: () => number = Math.random) {
    this.flocks = places.map(([x, z]) => {
      const birds: Bird[] = [];
      for (let k = 0; k < 80 && birds.length < PER_FLOCK; k++) {
        const a = rnd() * Math.PI * 2, r = 1 + Math.sqrt(rnd()) * 5, hx = x + Math.cos(a) * r, hz = z + Math.sin(a) * r;
        if (free(hx, hz)) birds.push({ hx, hz, x: hx, y: surfaceY(hx, hz), z: hz, yaw: rnd() * 6.28, turn: 0, peck: rnd() * 6, flap: rnd() * 6, up: 0, a: rnd() * 6.28, r: 7 + rnd() * 9, h: 9 + rnd() * 7 });
      }
      return { x, z, flying: 0, birds };
    }).filter((f) => f.birds.length > 3);
    const n = Math.max(1, this.flocks.reduce((s, f) => s + f.birds.length, 0)), mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.body = new THREE.InstancedMesh(bodyGeometry(), mat, n);
    this.wings = [new THREE.InstancedMesh(wingGeometry(1), mat, n), new THREE.InstancedMesh(wingGeometry(-1), mat, n)];
    const tone = new THREE.Color();
    for (let i = 0; i < n; i++) {
      tone.setScalar(rnd() < 0.15 ? 1.5 : 0.75 + rnd() * 0.4);
      for (const im of [this.body, ...this.wings]) im.setColorAt(i, tone);
    }
    for (const im of [this.body, ...this.wings]) { im.frustumCulled = false; im.count = 0; this.group.add(im); }
    this.body.castShadow = true;
  }

  /** Devuelve cuántas bandadas han echado a volar en este fotograma. */
  update(dt: number, at: { x: number; z: number }, scares: readonly Scare[]) {
    let n = 0, gone = 0;
    for (const f of this.flocks) {
      if ((f.x - at.x) ** 2 + (f.z - at.z) ** 2 > SEEN * SEEN) { f.flying = 0; continue; }
      // cuanto más deprisa llega alguien, desde más lejos se espantan; a quien pasea casi lo ignoran
      const threat = scares.some((s) => Math.hypot(s.x - f.x, s.z - f.z) < 5 + Math.max(0, s.v - 3) * 0.9 && s.v > 3.2);
      const crowded = scares.some((s) => Math.hypot(s.x - f.x, s.z - f.z) < 16 && s.v > 0.5);
      if (threat) { if (f.flying === 0) gone++; f.flying = BACK; } else if (!crowded || f.flying > 1) f.flying = Math.max(0, f.flying - dt);
      for (const b of f.birds) { this.move(b, f, dt, scares); this.draw(b, n++); }
    }
    for (const im of [this.body, ...this.wings]) { im.count = n; im.instanceMatrix.needsUpdate = true; }
    return gone;
  }

  private move(b: Bird, f: Flock, dt: number, scares: readonly Scare[]) {
    const ease = (k: number) => 1 - Math.exp(-dt * k);
    b.up += ((f.flying > 0 ? 1 : 0) - b.up) * ease(f.flying > 0 ? 1.6 : 0.8);
    if (f.flying > 0 || b.up > 0.04) {
      b.a += (dt * 8) / b.r;
      const tx = f.flying > 0 ? f.x + Math.cos(b.a) * b.r : b.hx, tz = f.flying > 0 ? f.z + Math.sin(b.a) * b.r : b.hz, k = ease(f.flying > 0 ? 1.8 : 1.3);
      const dx = (tx - b.x) * k, dz = (tz - b.z) * k;
      b.x += dx; b.z += dz;
      b.y = surfaceY(b.x, b.z) + b.h * b.up;
      if (Math.hypot(dx, dz) > dt * 0.4) b.yaw = Math.atan2(dx, dz);
      b.flap += dt * (f.flying > 0 ? 34 : 24);
      return;
    }
    b.up = 0;
    b.peck += dt * 2.2;
    b.turn -= dt;
    if (b.turn < 0) { b.turn = 0.6 + this.rnd() * 2.5; b.yaw += (this.rnd() - 0.5) * 2.4; if (Math.hypot(b.x - b.hx, b.z - b.hz) > 1.5) b.yaw = Math.atan2(b.hx - b.x, b.hz - b.z); }
    let v = b.turn > 1.2 ? 0 : 0.28;
    // a quien pasa andando le abren hueco, sin volar
    for (const s of scares) if (Math.abs(s.x - b.x) < 1.6 && Math.abs(s.z - b.z) < 1.6) { b.yaw = Math.atan2(b.x - s.x, b.z - s.z); v = 1.3; }
    b.x += Math.sin(b.yaw) * v * dt;
    b.z += Math.cos(b.yaw) * v * dt;
    b.y = surfaceY(b.x, b.z);
  }

  private draw(b: Bird, i: number) {
    const fly = b.up > 0.04, nod = fly ? -0.15 : b.turn > 1.2 ? Math.max(0, Math.sin(b.peck * 3)) * 0.75 : 0, beat = Math.sin(b.flap) * 1.0 + 0.15;
    this.m.compose(this.p.set(b.x, b.y, b.z), this.q.setFromEuler(this.e.set(nod, b.yaw, 0)), this.one);
    this.body.setMatrixAt(i, this.m);
    // posada, las alas van plegadas: recogidas y pegadas a los costados
    for (const [k, s] of [[0, 1], [1, -1]] as const) {
      this.w.makeRotationZ(s * (fly ? beat : -1.2));
      if (!fly) this.w.scale(this.fold);
      this.w.setPosition(s * (fly ? 0.035 : 0.036), fly ? 0.17 : 0.183, fly ? 0 : -0.01);
      this.wings[k].setMatrixAt(i, this.w.premultiply(this.m));
    }
  }
}

const paint = (g: THREE.BufferGeometry, color: string) => {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
const ball = (r: [number, number, number], at: [number, number, number], color: string) => paint(new THREE.SphereGeometry(1, 8, 6).scale(...r).translate(...at), color);

/** Paloma bravía: 32 cm de la cabeza a la cola, mirando a +z. */
function bodyGeometry() {
  return mergeGeometries([
    ball([0.055, 0.06, 0.105], [0, 0.135, 0], '#8b929c'), ball([0.036, 0.055, 0.04], [0, 0.185, 0.085], '#4f6a62'), ball([0.027, 0.028, 0.032], [0, 0.235, 0.1], '#59616d'),
    paint(new THREE.ConeGeometry(0.009, 0.03, 5).rotateX(Math.PI / 2).translate(0, 0.23, 0.142), '#2f2b29'),
    paint(new THREE.BoxGeometry(0.06, 0.008, 0.11).translate(0, 0.135, -0.13), '#454b55'),
    paint(new THREE.BoxGeometry(0.008, 0.085, 0.008).translate(0.022, 0.042, 0.01), '#b8604f'), paint(new THREE.BoxGeometry(0.008, 0.085, 0.008).translate(-0.022, 0.042, 0.01), '#b8604f'),
  ].map((g) => g.toNonIndexed()));
}
/** Ala desde el hombro, con las dos franjas oscuras. */
function wingGeometry(s: 1 | -1) {
  const strip = (x0: number, x1: number, z0: number, z1: number, color: string) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([s * x0, 0, z0, s * x1, 0, z0 * 0.6, s * x1, 0, z1 * 0.9, s * x0, 0, z0, s * x1, 0, z1 * 0.9, s * x0, 0, z1], 3));
    g.computeVertexNormals();
    return paint(g, color);
  };
  return mergeGeometries([strip(0, 0.13, 0.07, -0.06, '#a3aab3'), strip(0, 0.13, -0.06, -0.085, '#3b3f47'), strip(0.13, 0.27, 0.042, -0.075, '#767d88')]);
}
