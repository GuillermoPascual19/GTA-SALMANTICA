import * as THREE from 'three';
import { PHASE_PER_M, gait, rigHuman, type HumanRig } from './human';
import { surfaceAt, waterLevel } from './terrain';
import { currentAt } from './water';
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
const HEIGHT = 1.76;
const SWIM = 1.3; // m de agua a partir de los que ya no hace pie: nada con la cabeza fuera
const SWIM_SPEED = 1.3;
const SWIM_FAST = 2.1;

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
  /** No hace pie: nada, despacio y sin poder saltar. */
  swimming = false;
  private stroke = 0; // 0 andando, 1 en postura de nadar
  private readonly current = { x: 0, z: 0 };
  private airTime = 0;
  private jumpWanted = 0;
  private jumpHeld = false;
  private landing = 0; // > 0 tras un aterrizaje fuerte: aplastado y algo más lento
  private readonly rig: HumanRig;
  private phase = 0;
  private amp = 0; // amplitud del paso: entra y sale poco a poco
  private air = 0; // 0 en el suelo, 1 en postura de salto
  private idle = 0;
  private lean = 0;

  constructor(private readonly walkSpeed = 2.6, private readonly runSpeed = 6.2) {
    // estudiante de la USAL: cazadora granate, vaqueros y mochila
    this.rig = rigHuman(
      { build: 'ancho', top: 'cazadora', bottom: 'pantalon', hair: 'corto', backpack: true },
      { skin: '#dda985', hair: '#2b1d14', top: '#7a2b22', bottom: '#2c3f5e', shoes: '#2b2b2d', accent: '#2f4a3a' },
    );
    this.root.add(this.rig.mesh);
  }

  /** Coloca al personaje (teletransporte, bajar del coche): parado y en el suelo. */
  place(x: number, z: number, y = surfaceAt(x, z)) {
    const level = waterLevel(x, z);
    this.pos.set(x, y < level ? Math.max(y, level - SWIM) : y, z);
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
    const level = waterLevel(p.x, p.z), wet = Math.max(0, level - p.y);
    this.swimming = wet > SWIM - 0.1 && level - surfaceAt(p.x, p.z, p.y + STEP_UP) > SWIM;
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
    target *= 1 - 0.55 * Math.min(1, wet / SWIM); // el agua frena al andar
    let cx = 0, cz = 0;
    if (this.swimming) {
      target = (run ? SWIM_FAST : SWIM_SPEED) * amount;
      ({ x: cx, z: cz } = currentAt(p.x, p.z, this.current));
    }
    const rate = this.swimming ? 2.5 : this.grounded ? 10 : 1.5;
    const k = Math.min(1, dt * rate);
    v.x += (wx * target + cx - v.x) * k;
    v.z += (wz * target + cz - v.z) * k;

    // --- vertical: salto (con margen "coyote" al salir de un borde) y gravedad ---
    if (this.jumpWanted > 0 && (this.grounded || this.airTime < COYOTE) && v.y <= 0.01) {
      v.y = JUMP_SPEED;
      this.grounded = false;
      this.airTime = COYOTE; // no permite un segundo salto en el aire
      this.jumpWanted = 0;
    }
    // nadando, el agua lo sube hasta dejarle la cabeza fuera y le quita la inercia de la caída
    v.y += (this.swimming ? (level - SWIM - p.y) * 14 - v.y * 5 : -PLAYER_GRAVITY) * dt;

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
      if (!this.grounded && wet === 0 && -v.y > HARD_LANDING) this.landing = Math.min(0.6, (-v.y - HARD_LANDING) * 0.08 + 0.25);
      p.y = floor;
      v.y = 0;
      this.grounded = true;
    } else if (this.swimming) {
      this.grounded = false;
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
    const b = this.rig.bones, ease = (k: number) => Math.min(1, dt * k);
    const running = run && this.speed > this.walkSpeed * 1.2;
    const want = this.speed < 0.15 ? 0 : running ? 0.8 : 0.3 + 0.24 * Math.min(1, this.speed / this.walkSpeed);
    this.amp += (want - this.amp) * ease(9);
    this.stroke += ((this.swimming ? 1 : 0) - this.stroke) * ease(5);
    this.air += ((this.grounded || this.swimming ? 0 : 1) - this.air) * ease(this.grounded ? 14 : 9);
    this.lean += ((running ? 0.16 : 0.03 * Math.min(1, this.speed)) - this.lean) * ease(6);
    // la zancada marca la fase para que los pies no patinen; corriendo hay vuelo entre apoyo y apoyo
    if (this.speed > 0.05) this.phase = (this.phase + (dt * this.speed * PHASE_PER_M * (running ? 0.72 : 1)) / Math.max(0.3, this.amp)) % (Math.PI * 2);
    this.idle += dt;
    const g = gait(this.phase, this.amp), k = 1 - this.air, up = Math.max(-1, Math.min(1, this.vel.y / JUMP_SPEED));
    const crouch = Math.min(1, this.landing / 0.3) * k; // rodillas dobladas al caer de alto
    const still = 1 - Math.min(1, this.amp / 0.3), breath = Math.sin(this.idle * 1.7) * 0.012 * still;
    b.thighL.rotation.x = g.thighL * k + this.air * (-0.75 - 0.1 * up) - crouch * 0.8;
    b.thighR.rotation.x = g.thighR * k + this.air * (0.15 - 0.2 * up) - crouch * 0.8;
    b.shinL.rotation.x = g.kneeL * k + this.air * 1.1 + crouch * 1.5;
    b.shinR.rotation.x = g.kneeR * k + this.air * 0.55 + crouch * 1.5;
    b.footL.rotation.x = -(g.thighL + g.kneeL) * 0.55 * k + this.air * 0.35 - crouch * 0.7;
    b.footR.rotation.x = -(g.thighR + g.kneeR) * 0.55 * k + this.air * 0.35 - crouch * 0.7;
    b.armL.rotation.set(g.armL * k - this.air * 0.5, 0, this.air * 0.55 + 0.02 + breath);
    b.armR.rotation.set(g.armR * k - this.air * 0.7, 0, -this.air * 0.55 - 0.02 - breath);
    b.foreL.rotation.x = g.elbow * k - this.air * 0.8;
    b.foreR.rotation.x = g.elbow * k - this.air * 0.8;
    // los hombros giran al revés que la cadera, y la cabeza se queda mirando al frente
    const twist = Math.sin(this.phase) * this.amp * 0.16 * k;
    b.hips.rotation.set(0, -twist * 0.6, Math.cos(this.phase) * this.amp * 0.05 * k);
    b.chest.rotation.set(this.lean + crouch * 0.35 + breath, twist * 1.6, -Math.cos(this.phase) * this.amp * 0.05 * k);
    b.head.rotation.set(-this.lean * 0.8 - crouch * 0.2, -twist + Math.sin(this.idle * 0.43) * 0.16 * still, 0);
    if (this.stroke > 0.01) {
      // braza: los brazos abren y recogen delante del pecho y las piernas baten detrás
      const s = this.stroke, t = this.idle * (this.speed > 0.8 ? 4.2 : 2.6), open = 0.5 + 0.5 * Math.sin(t), kick = Math.sin(t * 2) * 0.35;
      const mix = (a: number, w: number) => a + (w - a) * s;
      b.armL.rotation.set(mix(b.armL.rotation.x, -1.45), 0, mix(b.armL.rotation.z, 0.15 + open * 0.9));
      b.armR.rotation.set(mix(b.armR.rotation.x, -1.45), 0, mix(b.armR.rotation.z, -0.15 - open * 0.9));
      b.foreL.rotation.x = b.foreR.rotation.x = mix(b.foreL.rotation.x, -0.5 * (1 - open));
      b.thighL.rotation.x = mix(b.thighL.rotation.x, 0.35 + kick);
      b.thighR.rotation.x = mix(b.thighR.rotation.x, 0.35 - kick);
      b.chest.rotation.x = mix(b.chest.rotation.x, 0.3);
      b.head.rotation.x = mix(b.head.rotation.x, -0.3);
    }
    const flight = running ? Math.abs(Math.cos(this.phase)) * 0.05 : 0;
    this.rig.mesh.position.y = (flight - g.drop) * k - crouch * 0.24;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }
}
