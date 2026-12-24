import * as THREE from 'three';
import { Spring, wrapAngle, type Collider } from './physics';
import { groundY } from './terrain';

/** Inclinación al volante (rad): algo más baja que a pie, para ver la calle. */
const DRIVE_PITCH = 0.2;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Lo que la cámara necesita saber del coche. */
export interface Chased { pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; yawRate: number; speed: number; push: number }

/** Cámara en tercera persona que sigue al personaje o al coche sin atravesar paredes ni el suelo. */
export class FollowCamera {
  yaw = Math.PI * 0.15;
  /** Punto al que mira en el último fotograma. */
  readonly target = new THREE.Vector3();
  private pitch = 0.32;
  private dist = 6.5;
  private idle = 9; // segundos desde el último giro a mano
  private rush = 0; // 0 parado … 1 a toda velocidad, suavizado
  private tilt = 0;
  private lead = 0;
  private readonly push = new Spring(26, 0.8); // la cámara se queda atrás al acelerar y se echa encima al frenar
  private readonly baseFov: number;
  private descend = 0; // > 0 mientras baja de la vista aérea a la calle
  private readonly want = new THREE.Vector3();
  private readonly free = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) { this.baseFov = camera.fov; }

  /** Giro manual, en radianes. */
  look(dYaw: number, dPitch: number) {
    this.idle = 0;
    this.yaw += dYaw;
    this.pitch = clamp(this.pitch + dPitch, 0.05, 1.2);
  }

  /** Acerca (dir < 0) o aleja (dir > 0). */
  zoom(dir: number) {
    this.dist = clamp(this.dist * (1 + dir * 0.1), 3, 30);
  }

  /** Se coloca detrás de alguien que mira hacia `yaw`. */
  behind(yaw: number, driving = false) {
    this.yaw = yaw + Math.PI;
    this.idle = 9;
    if (driving) this.pitch = DRIVE_PITCH;
  }

  /**
   * Cámara de persecución: va tras la trayectoria más que tras el morro (así se ve el derrape), se abre con la
   * velocidad, se inclina en las curvas y, si se gira a mano, espera un momento antes de volver.
   */
  chase(dt: number, car: Chased, height: number, dist: number, o: { looking: boolean; back: boolean; shake: number }, collider: Collider) {
    const v = Math.hypot(car.vel.x, car.vel.z), ease = (k: number) => 1 - Math.exp(-dt * k);
    this.idle = o.looking ? 0 : this.idle + dt;
    const going = v > 3 && car.speed > 0 ? Math.atan2(car.vel.x, car.vel.z) : car.yaw;
    const want = car.yaw + Math.max(-0.9, Math.min(0.9, wrapAngle(going - car.yaw))) * 0.7;
    if (this.idle > 1.1) {
      this.yaw += wrapAngle(want + Math.PI - this.yaw) * ease(v > 1 ? 2.6 + v * 0.09 : 0.5);
      if (v > 3) this.pitch += (DRIVE_PITCH - this.pitch) * ease(1.5);
    }
    this.rush += (Math.min(1, v / 36) - this.rush) * ease(2.5);
    this.push.step(clamp(car.push * 0.055, -0.7, 0.6), Math.min(dt, 1 / 30));
    this.lead += (clamp(car.yawRate * -0.9, -1.2, 1.2) * Math.min(1, v / 12) - this.lead) * ease(3);
    this.tilt += (clamp(car.yawRate * v * 0.0022, -0.045, 0.045) - this.tilt) * ease(4);
    this.setFov(this.baseFov + 20 * this.rush ** 1.4);
    const rumble = o.shake + Math.max(0, this.rush - 0.65) * 0.05;
    const keep = this.yaw;
    if (o.back) this.yaw = car.yaw;
    // al mirar por el retrovisor la cámara salta al otro lado, sin barrido
    this.update(dt, car.pos, { height, minDist: dist * (1 - 0.06 * this.rush) + this.push.x, shake: rumble, snap: o.back !== this.wasBack, lead: o.back ? 0 : this.lead }, collider);
    this.wasBack = o.back;
    this.yaw = keep;
    if (!o.back) this.camera.rotateZ(this.tilt);
  }
  private wasBack = false;

  private setFov(fov: number) {
    if (Math.abs(this.camera.fov - fov) < 0.02) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Vuelve al encuadre normal al dejar el coche. */
  relax(dt: number) {
    this.rush = this.tilt = this.lead = 0;
    this.wasBack = false;
    this.setFov(this.camera.fov + (this.baseFov - this.camera.fov) * Math.min(1, dt * 5));
  }

  /** Mira en la misma dirección que la vista aérea, para no desorientar al bajar. */
  alignWith(from: THREE.Vector3, to: THREE.Vector3) {
    this.yaw = Math.atan2(from.x - to.x, from.z - to.z);
  }

  /** Empieza a bajar desde la vista aérea. */
  startDescent() { this.descend = 1; }

  /** `height`: altura del punto que se mira sobre `at`. `shake`: amplitud de la sacudida por golpes (m). */
  update(dt: number, at: THREE.Vector3, o: { height: number; minDist?: number; shake?: number; snap?: boolean; lead?: number }, collider: Collider) {
    const { want, free, camera } = this;
    const dist = Math.max(this.dist, o.minDist ?? 0);
    // `lead`: mira un poco hacia dentro de la curva
    this.target.set(at.x - Math.cos(this.yaw) * -(o.lead ?? 0), at.y + o.height, at.z + Math.sin(this.yaw) * -(o.lead ?? 0));
    want.set(
      at.x + Math.sin(this.yaw) * Math.cos(this.pitch) * dist,
      at.y + o.height + Math.sin(this.pitch) * dist,
      at.z + Math.cos(this.yaw) * Math.cos(this.pitch) * dist,
    );
    free.copy(want);
    collider.resolve(want, 0.4);
    if (free.distanceToSquared(want) > 0.01) want.y = Math.max(want.y, at.y + 1.8);
    // nunca bajo el suelo en las cuestas
    want.y = Math.max(want.y, groundY(want.x, want.z) + 0.6);
    // al bajar del mapa la cámara desciende despacio; después sigue al jugador de cerca
    this.descend = Math.max(0, this.descend - dt / 1.2);
    camera.position.lerp(want, o.snap ? 1 : Math.min(1, dt * (this.descend > 0 ? 2 + (1 - this.descend) * 10 : o.lead === undefined ? 12 : 16)));
    if (o.shake) {
      camera.position.x += (Math.random() - 0.5) * o.shake;
      camera.position.y += (Math.random() - 0.5) * o.shake;
    }
    camera.lookAt(this.target);
  }
}
