import * as THREE from 'three';
import { mergeColored } from './meshes';
import { surfaceAt } from './terrain';
import { backpackParts } from './people';
import { Collider, substeps, wrapAngle } from './physics';

// Se reexporta para no tocar a quien ya lo importa desde aquí.
export { Collider };

/**
 * Gravedad del personaje. Es el doble de la real a propósito: con 9,8 m/s² los saltos de un juego en tercera
 * persona se sienten "lunares" porque la cámara exagera la altura. Con 20 m/s² y 4,7 m/s el salto sube 0,55 m
 * y dura 0,47 s, que es lo que salta una persona.
 */
export const PLAYER_GRAVITY = 20;
export const JUMP_SPEED = 4.7;
const STEP_UP = 0.45; // bordillo o escalón que se sube sin saltar
const SNAP_DOWN = 0.4; // al bajar una cuesta se sigue pegado al suelo en vez de "volar"
const COYOTE = 0.12; // margen para saltar justo después de salir de un borde
const JUMP_BUFFER = 0.15; // si se pulsa saltar un poco antes de tocar el suelo, salta al aterrizar
const HARD_LANDING = 9; // m/s de caída a partir de los que se nota el golpe (unos 2 m)
const RADIUS = 0.35;
const HEIGHT = 1.8;

export interface WalkInput { x: number; z: number; run: boolean; jump?: boolean }

/** Personaje del jugador: modelo procedural con brazos y piernas que se balancean. */
export class Player {
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  yaw = 0; // hacia dónde mira el personaje
  speed = 0; // velocidad horizontal
  /** Velocidad (m/s): horizontal en x/z y vertical en y. */
  readonly vel = new THREE.Vector3();
  grounded = true;
  private airTime = 0;
  private jumpWanted = 0;
  private jumpHeld = false;
  private landing = 0; // > 0 tras un aterrizaje fuerte: aplastado y algo más lento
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

  /** Coloca al personaje (teletransporte, bajar del coche): parado y en el suelo. */
  place(x: number, z: number, y = surfaceAt(x, z)) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.grounded = true;
    this.airTime = this.landing = this.jumpWanted = 0;
    this.root.position.copy(this.pos);
  }

  /** Mueve al jugador según la entrada (dirección relativa a la cámara). */
  update(dt: number, input: WalkInput, camYaw: number, collider: Collider) {
    // el salto se dispara al pulsar, no mientras se mantiene
    if (input.jump && !this.jumpHeld) this.jumpWanted = JUMP_BUFFER;
    this.jumpHeld = !!input.jump;

    const len = Math.hypot(input.x, input.z);
    let wx = 0, wz = 0; // dirección deseada (unitaria)
    if (len > 0) {
      // adelante = hacia donde mira la cámara
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
      const rx = -fz, rz = fx;
      wx = (fx * -input.z + rx * input.x) / len;
      wz = (fz * -input.z + rz * input.x) / len;
      this.yaw += wrapAngle(Math.atan2(wx, wz) - this.yaw) * Math.min(1, dt * 12);
    }
    const { n, h } = substeps(dt);
    for (let i = 0; i < n; i++) this.step(h, wx, wz, Math.min(1, len), input.run, collider);
    this.animate(dt, input.run);
  }

  private step(dt: number, wx: number, wz: number, amount: number, run: boolean, collider: Collider) {
    const p = this.pos, v = this.vel;
    this.landing = Math.max(0, this.landing - dt);
    this.jumpWanted = Math.max(0, this.jumpWanted - dt);

    // --- horizontal: se acelera hacia la velocidad deseada; en el aire casi no se puede corregir ---
    let target = amount > 0 ? (run ? this.runSpeed : this.walkSpeed) * amount : 0;
    if (amount > 0 && this.grounded) {
      // cuesta arriba se va más despacio (pendiente de lo que se pisa, en la dirección de la marcha:
      // sobre un puente cuenta el tablero, no la orilla del cauce que queda debajo)
      const top = p.y + STEP_UP;
      const grade = surfaceAt(p.x + wx * 0.5, p.z + wz * 0.5, top) - surfaceAt(p.x - wx * 0.5, p.z - wz * 0.5, top);
      target *= grade > 0 ? 1 / (1 + grade * 1.5) : Math.min(1.1, 1 - grade * 0.3);
    }
    if (this.landing > 0) target *= 0.35;
    const rate = this.grounded ? 10 : 1.5;
    const k = Math.min(1, dt * rate);
    v.x += (wx * target - v.x) * k;
    v.z += (wz * target - v.z) * k;

    // --- vertical: salto (con margen "coyote" al salir de un borde) y gravedad ---
    if (this.jumpWanted > 0 && (this.grounded || this.airTime < COYOTE) && v.y <= 0.01) {
      v.y = JUMP_SPEED;
      this.grounded = false;
      this.airTime = COYOTE; // no permite un segundo salto en el aire
      this.jumpWanted = 0;
    }
    v.y -= PLAYER_GRAVITY * dt;

    p.x += v.x * dt;
    p.z += v.z * dt;
    p.y += v.y * dt;

    // --- paredes: fachadas siempre; pretiles solo si el cuerpo está a su altura ---
    if (collider.resolve(p, RADIUS, p.y + 0.15, p.y + HEIGHT)) {
      // se pierde la velocidad contra la pared y se conserva la que va a lo largo de ella
      const c = collider.contact, vn = v.x * c.nx + v.z * c.nz;
      if (vn < 0) { v.x -= vn * c.nx; v.z -= vn * c.nz; }
    }

    // --- suelo: el más alto que quede por debajo de los pies (más un escalón) ---
    const floor = surfaceAt(p.x, p.z, p.y + STEP_UP);
    if (p.y <= floor) {
      if (!this.grounded && -v.y > HARD_LANDING) this.landing = Math.min(0.6, (-v.y - HARD_LANDING) * 0.08 + 0.25);
      p.y = floor;
      v.y = 0;
      this.grounded = true;
    } else if (this.grounded && v.y <= 0 && p.y - floor < SNAP_DOWN) {
      p.y = floor; // bajando una cuesta o un bordillo
      v.y = 0;
    } else {
      this.grounded = false;
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    this.speed = Math.hypot(v.x, v.z);
  }

  private animate(dt: number, run: boolean) {
    this.phase += dt * (2.2 + this.speed * 1.9);
    const amp = Math.min(1, this.speed / this.walkSpeed) * (run ? 0.85 : 0.6);
    if (this.grounded) {
      const s = Math.sin(this.phase) * amp;
      this.legL.rotation.x = s;
      this.legR.rotation.x = -s;
      this.armL.rotation.x = -s * 0.8;
      this.armR.rotation.x = s * 0.8;
      const squash = this.landing > 0 ? -0.12 * Math.min(1, this.landing / 0.3) : 0;
      this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * amp + 0.1 + squash;
      this.body.rotation.x = run ? 0.12 * amp : 0;
    } else {
      // en el aire: piernas recogidas y brazos arriba al subir, estirados al caer
      const up = this.vel.y > 0 ? 1 : 0;
      this.legL.rotation.x = 0.5;
      this.legR.rotation.x = -0.2;
      this.armL.rotation.x = this.armR.rotation.x = up ? -1.1 : -0.5;
      this.body.position.y = 0.1;
      this.body.rotation.x = 0.05;
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }
}
