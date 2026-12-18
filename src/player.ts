import * as THREE from 'three';
import { mergeColored, type WallSeg } from './city';
import { surfaceY } from './terrain';
import { backpackParts } from './people';

/** Rejilla de paredes para resolver colisiones círculo-segmento rápidamente. */
export class Collider {
  private grid = new Map<string, WallSeg[]>();
  private readonly cell = 16;

  constructor(walls: WallSeg[]) {
    for (const s of walls) {
      const x0 = Math.floor(Math.min(s.ax, s.bx) / this.cell), x1 = Math.floor(Math.max(s.ax, s.bx) / this.cell);
      const z0 = Math.floor(Math.min(s.az, s.bz) / this.cell), z1 = Math.floor(Math.max(s.az, s.bz) / this.cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const k = x + ',' + z;
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(s);
      }
    }
  }

  /** Empuja el punto fuera de las paredes cercanas. */
  resolve(p: THREE.Vector3, r: number) {
    const cx = Math.floor(p.x / this.cell), cz = Math.floor(p.z / this.cell);
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const s of this.grid.get(cx + i + ',' + (cz + j)) ?? []) {
          const dx = s.bx - s.ax, dz = s.bz - s.az;
          const l2 = dx * dx + dz * dz;
          if (l2 < 1e-6) continue;
          const t = Math.max(0, Math.min(1, ((p.x - s.ax) * dx + (p.z - s.az) * dz) / l2));
          const qx = s.ax + dx * t, qz = s.az + dz * t;
          const ex = p.x - qx, ez = p.z - qz;
          const d = Math.hypot(ex, ez);
          if (d < r && d > 1e-6) {
            p.x = qx + (ex / d) * r;
            p.z = qz + (ez / d) * r;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
  }
}

/** Personaje del jugador: modelo procedural con brazos y piernas que se balancean. */
export class Player {
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  yaw = 0; // hacia dónde mira el personaje
  speed = 0;
  private legL: THREE.Object3D;
  private legR: THREE.Object3D;
  private armL: THREE.Object3D;
  private armR: THREE.Object3D;
  private body: THREE.Object3D;
  private phase = 0;

  constructor(private readonly walkSpeed = 2.6, private readonly runSpeed = 6.2) {
    const mat = (c: string) => new THREE.MeshLambertMaterial({ color: c });
    const jacket = mat('#7a2b22'), jeans = mat('#26324a'), skin = mat('#e0ac85'), dark = mat('#1d1a18'), hair = mat('#2b1d14');

    this.body = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.48, 4, 10).scale(1, 1, 0.68), jacket);
    torso.position.y = 1.27;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), skin);
    head.position.y = 1.76;
    const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    hairMesh.position.y = 1.78;
    // mochila de estudiante (la misma que llevan los peatones) con sus dos asas
    const [bag, pocket] = backpackParts(0.03);
    const strap = (x: number) => new THREE.BoxGeometry(0.05, 0.5, 0.36).translate(x, 1.3, -0.02);
    const backpack = new THREE.Mesh(
      mergeColored([[bag, '#2f4a3a'], [pocket, '#3d5c49'], [strap(0.13), '#1d1a18'], [strap(-0.13), '#1d1a18']]),
      new THREE.MeshLambertMaterial({ vertexColors: true }),
    );
    this.body.add(torso, head, hairMesh, backpack);

    const limb = (len: number, r: number, m: THREE.Material, foot?: THREE.Material) => {
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), m);
      mesh.position.y = -len / 2 - r;
      pivot.add(mesh);
      if (foot) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.28), foot);
        f.position.set(0, -len - r * 2 + 0.02, 0.06);
        pivot.add(f);
      }
      return pivot;
    };
    this.legL = limb(0.7, 0.09, jeans, dark); this.legL.position.set(0.12, 0.93, 0);
    this.legR = limb(0.7, 0.09, jeans, dark); this.legR.position.set(-0.12, 0.93, 0);
    this.armL = limb(0.5, 0.075, jacket); this.armL.position.set(0.31, 1.5, 0);
    this.armR = limb(0.5, 0.075, jacket); this.armR.position.set(-0.31, 1.5, 0);
    this.body.add(this.legL, this.legR, this.armL, this.armR);
    this.root.add(this.body);
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  }

  /** Mueve al jugador según la entrada (dirección relativa a la cámara). */
  update(dt: number, input: { x: number; z: number; run: boolean }, camYaw: number, collider: Collider) {
    const len = Math.hypot(input.x, input.z);
    const target = len > 0 ? (input.run ? this.runSpeed : this.walkSpeed) : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * 8);
    if (len > 0) {
      // adelante = hacia donde mira la cámara
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
      const rx = -fz, rz = fx;
      const mx = (fx * -input.z + rx * input.x) / len, mz = (fz * -input.z + rz * input.x) / len;
      const want = Math.atan2(mx, mz);
      let d = want - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * 12);
    }
    this.pos.x += Math.sin(this.yaw) * this.speed * dt;
    this.pos.z += Math.cos(this.yaw) * this.speed * dt;
    collider.resolve(this.pos, 0.35);
    this.pos.y = surfaceY(this.pos.x, this.pos.z);

    this.phase += dt * (2.2 + this.speed * 1.9);
    const amp = Math.min(1, this.speed / this.walkSpeed) * (input.run ? 0.85 : 0.6);
    const s = Math.sin(this.phase) * amp;
    this.legL.rotation.x = s;
    this.legR.rotation.x = -s;
    this.armL.rotation.x = -s * 0.8;
    this.armR.rotation.x = s * 0.8;
    this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * amp + 0.1;
    this.body.rotation.x = input.run ? 0.12 * amp : 0;

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }
}
