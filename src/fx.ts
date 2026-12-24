import * as THREE from 'three';
import { surfaceAt } from './terrain';

/** Bolas translúcidas que suben y se deshacen: humo del motor averiado o goma quemada. */
export class Smoke {
  readonly mesh: THREE.InstancedMesh;
  private readonly puffs;
  private next = 0;
  private wait = 0;
  private readonly m = new THREE.Matrix4();

  constructor(color = '#4b4845', opacity = 0.35, private readonly max = 26, private readonly life = 2.4, private readonly grow = 0.28, private readonly rise = 1.3) {
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false }), max);
    this.puffs = Array.from({ length: max }, () => ({ x: 0, y: 0, z: 0, age: 99 }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** `rate`: bolas por segundo que salen de (x, y, z). */
  update(dt: number, rate: number, x: number, y: number, z: number) {
    this.wait -= dt;
    if (rate > 0 && this.wait <= 0) {
      this.wait = 1 / rate;
      const p = this.puffs[this.next = (this.next + 1) % this.max];
      p.x = x + (Math.random() - 0.5) * 0.5; p.y = y; p.z = z + (Math.random() - 0.5) * 0.5; p.age = 0;
    }
    let any = false;
    this.puffs.forEach((p, i) => {
      p.age += dt;
      p.y += dt * this.rise;
      p.x += dt * 0.35;
      const out = this.life * 0.35, s = p.age < this.life ? 0.12 + p.age * this.grow * Math.min(1, (this.life - p.age) / out) : 0;
      if (s > 0) any = true;
      this.mesh.setMatrixAt(i, this.m.makeScale(s, s, s).setPosition(p.x, p.y, p.z));
    });
    this.mesh.visible = any;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const MARKS = 900, WIDTH = 0.19;

/** Marcas de goma en el asfalto: una tira de cuadriláteros por rueda; las más viejas se van reciclando. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly pos = new THREE.BufferAttribute(new Float32Array(MARKS * 6 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly col = new THREE.BufferAttribute(new Float32Array(MARKS * 6 * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private next = 0;
  private last: ({ x: number; y: number; z: number; lx: number; lz: number; a: number } | null)[] = [];

  constructor() {
    const g = new THREE.BufferGeometry().setAttribute('position', this.pos).setAttribute('color', this.col);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#14110f', vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** `wheels`: puntos de apoyo; `skid`: cuánto patinan (0 no deja marca); `y`: altura del coche. */
  update(wheels: readonly { x: number; z: number }[], skid: number, y: number) {
    wheels.forEach((w, i) => {
      const old = this.last[i];
      if (skid < 0.25) { this.last[i] = null; return; }
      const a = Math.min(0.6, skid * 0.65);
      if (!old) { this.last[i] = { x: w.x, y: surfaceAt(w.x, w.z, y + 0.6) + 0.075, z: w.z, lx: 0, lz: 0, a: 0 }; return; }
      const dx = w.x - old.x, dz = w.z - old.z, d = Math.hypot(dx, dz);
      if (d < 0.35) return;
      if (d > 4) { this.last[i] = null; return; } // se ha teletransportado
      const n = { x: w.x, y: surfaceAt(w.x, w.z, y + 0.6) + 0.075, z: w.z, lx: (dz / d) * WIDTH / 2, lz: (-dx / d) * WIDTH / 2, a };
      if (!old.lx && !old.lz) { old.lx = n.lx; old.lz = n.lz; }
      const at = this.next * 6;
      this.next = (this.next + 1) % MARKS;
      ([[old, 1], [n, 1], [n, -1], [old, 1], [n, -1], [old, -1]] as const).forEach(([p, s], k) => {
        this.pos.setXYZ(at + k, p.x + p.lx * s, p.y, p.z + p.lz * s);
        this.col.setXYZW(at + k, 1, 1, 1, p.a);
      });
      this.pos.addUpdateRange(at * 3, 18);
      this.col.addUpdateRange(at * 4, 24);
      this.pos.needsUpdate = this.col.needsUpdate = true;
      this.last[i] = n;
    });
  }
}

/** Chispas de la chapa contra la piedra, o gotas de agua. */
export class Sparks {
  readonly mesh: THREE.InstancedMesh;
  private readonly bits: { p: THREE.Vector3; v: THREE.Vector3; age: number }[];
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private static readonly Z = new THREE.Vector3(0, 0, 1);

  constructor(color = '#ffc561', size = 1, max = 48, private readonly life = 0.55, private readonly up = 3) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.025 * size, 0.025 * size, 0.2), new THREE.MeshBasicMaterial({ color, toneMapped: false }), max);
    this.bits = Array.from({ length: max }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: 9 }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  emit(n: number, x: number, y: number, z: number, vx: number, vz: number) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next = (this.next + 1) % this.bits.length];
      b.p.set(x, y, z);
      b.v.set(vx * 0.45 + (Math.random() - 0.5) * 5, 1 + Math.random() * this.up, vz * 0.45 + (Math.random() - 0.5) * 5);
      b.age = Math.random() * 0.15;
    }
  }

  update(dt: number) {
    let any = false;
    this.bits.forEach((b, i) => {
      b.age += dt;
      if (b.age > this.life) { this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); return; }
      any = true;
      b.v.y -= 12 * dt;
      b.p.addScaledVector(b.v, dt);
      this.q.setFromUnitVectors(Sparks.Z, this.dir.copy(b.v).normalize());
      this.mesh.setMatrixAt(i, this.m.compose(b.p, this.q, this.one));
    });
    if (any || this.mesh.visible) this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = any;
  }
}
