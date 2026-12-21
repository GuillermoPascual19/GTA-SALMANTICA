import * as THREE from 'three';
import { wrapAngle, type Collider } from './physics';
import { groundY } from './terrain';

/** Inclinación al volante (rad): algo más baja que a pie, para ver la calle. */
const DRIVE_PITCH = 0.28;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Cámara en tercera persona que sigue al personaje o al coche sin atravesar paredes ni el suelo. */
export class FollowCamera {
  yaw = Math.PI * 0.15;
  /** Punto al que mira en el último fotograma. */
  readonly target = new THREE.Vector3();
  private pitch = 0.32;
  private dist = 6.5;
  private descend = 0; // > 0 mientras baja de la vista aérea a la calle
  private readonly want = new THREE.Vector3();
  private readonly free = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  /** Giro manual, en radianes. */
  look(dYaw: number, dPitch: number) {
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
    if (driving) this.pitch = DRIVE_PITCH;
  }

  /** Gira poco a poco hasta quedar detrás de alguien que mira hacia `yaw`. */
  easeBehind(yaw: number, amount: number) {
    this.yaw += wrapAngle(yaw + Math.PI - this.yaw) * Math.min(1, amount);
  }

  /** Mira en la misma dirección que la vista aérea, para no desorientar al bajar. */
  alignWith(from: THREE.Vector3, to: THREE.Vector3) {
    this.yaw = Math.atan2(from.x - to.x, from.z - to.z);
  }

  /** Empieza a bajar desde la vista aérea. */
  startDescent() { this.descend = 1; }

  /** `height`: altura del punto que se mira sobre `at`. `shake`: amplitud de la sacudida por golpes (m). */
  update(dt: number, at: THREE.Vector3, o: { height: number; minDist?: number; shake?: number }, collider: Collider) {
    const { want, free, camera } = this;
    const dist = Math.max(this.dist, o.minDist ?? 0);
    this.target.set(at.x, at.y + o.height, at.z);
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
    camera.position.lerp(want, Math.min(1, dt * (this.descend > 0 ? 2 + (1 - this.descend) * 10 : 12)));
    if (o.shake) {
      camera.position.x += (Math.random() - 0.5) * o.shake;
      camera.position.y += (Math.random() - 0.5) * o.shake;
    }
    camera.lookAt(this.target);
  }
}
