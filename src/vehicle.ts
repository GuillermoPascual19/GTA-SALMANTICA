import * as THREE from 'three';
import { carGeometry } from './models';
import type { Collider } from './player';
import { pitchAt, surfaceY } from './terrain';

export interface DriveInput {
  throttle: number; // -1 (frenar / marcha atrás) .. 1
  steer: number; // -1 (izquierda) .. 1 (derecha)
  handbrake: boolean;
}

const WHEELBASE = 2.7;
const MAX_STEER = 0.6; // rad
const ACCEL = 6.5; // m/s²
const BRAKE = 14;
const REVERSE_MAX = 6;
const DRAG = 0.6;
const HALF = 1.25; // distancia del centro a los círculos de colisión delantero y trasero
const RADIUS = 1.0;
const PLAYER_COLOR = '#b5452b'; // el rojo teja de la marca, para distinguir tu coche

/**
 * Coche del jugador: modelo de bicicleta sencillo (arcade) con colisiones contra las paredes.
 * Reutiliza la geometría del tráfico; solo cambia el material para teñir la carrocería.
 */
export class PlayerCar {
  readonly mesh: THREE.Mesh;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  speed = 0; // m/s, negativa en marcha atrás
  private steer = 0;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly front = new THREE.Vector3();
  private readonly back = new THREE.Vector3();

  constructor(private readonly maxSpeed: number) {
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, color: PLAYER_COLOR });
    this.mesh = new THREE.Mesh(carGeometry(), this.material);
    this.mesh.castShadow = true;
    this.mesh.visible = false;
  }

  get kmh() { return Math.round(Math.abs(this.speed) * 3.6); }
  get placed() { return this.mesh.visible; }

  place(x: number, z: number, yaw: number, color = PLAYER_COLOR) {
    this.pos.set(x, surfaceY(x, z), z);
    this.yaw = yaw;
    this.speed = this.steer = 0;
    this.material.color.set(color);
    this.mesh.visible = true;
    this.sync();
  }

  /** Punto junto a la puerta del conductor (lado izquierdo) para bajarse. */
  doorPoint(out: THREE.Vector3) {
    const x = this.pos.x + Math.cos(this.yaw) * 1.7, z = this.pos.z - Math.sin(this.yaw) * 1.7;
    return out.set(x, surfaceY(x, z), z);
  }

  update(dt: number, input: DriveInput, collider: Collider, obstacles: { x: number; z: number }[]) {
    // dirección: menos giro cuanto más rápido, y vuelve al centro sola
    const steerLimit = MAX_STEER / (1 + Math.abs(this.speed) * 0.06);
    this.steer += (input.steer * steerLimit - this.steer) * Math.min(1, dt * 6);

    if (input.throttle > 0) {
      this.speed += (this.speed < 0 ? BRAKE : ACCEL) * input.throttle * dt;
    } else if (input.throttle < 0) {
      this.speed += (this.speed > 0.2 ? -BRAKE : -ACCEL * 0.6) * -input.throttle * dt;
    }
    if (input.handbrake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), BRAKE * 1.4 * dt);
    this.speed -= this.speed * DRAG * dt * (input.throttle === 0 ? 1.5 : 0.3);
    this.speed = Math.max(-REVERSE_MAX, Math.min(this.maxSpeed, this.speed));
    if (input.throttle === 0 && Math.abs(this.speed) < 0.05) this.speed = 0;

    this.yaw -= (this.speed / WHEELBASE) * Math.tan(this.steer) * dt * (input.handbrake ? 1.5 : 1);
    this.pos.x += Math.sin(this.yaw) * this.speed * dt;
    this.pos.z += Math.cos(this.yaw) * this.speed * dt;

    // dos círculos (morro y maletero) contra paredes y otros coches
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.front.set(this.pos.x + fx * HALF, 0, this.pos.z + fz * HALF);
    this.back.set(this.pos.x - fx * HALF, 0, this.pos.z - fz * HALF);
    collider.resolve(this.front, RADIUS);
    collider.resolve(this.back, RADIUS);
    let hit = false;
    for (const o of obstacles) hit = pushOut(this.front, o, 2.0) || pushOut(this.back, o, 2.0) || hit;
    const nx = (this.front.x + this.back.x) / 2, nz = (this.front.z + this.back.z) / 2;
    const moved = (nx - this.pos.x) ** 2 + (nz - this.pos.z) ** 2;
    this.pos.x = nx;
    this.pos.z = nz;
    this.pos.y = surfaceY(nx, nz);
    if (hit || moved > 0.0004) this.speed *= hit ? 0.3 : 0.85; // golpe: pierde velocidad
    this.sync();
  }

  /** Impide que el personaje a pie atraviese el coche aparcado. */
  blockWalker(p: THREE.Vector3) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    for (const k of [-HALF, 0, HALF]) pushOut(p, { x: this.pos.x + fx * k, z: this.pos.z + fz * k }, 1.3);
  }

  private sync() {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(pitchAt(this.pos.x, this.pos.z, this.yaw, 3.6), this.yaw, 0, 'YXZ');
  }
}

function pushOut(p: THREE.Vector3, o: { x: number; z: number }, r: number) {
  const dx = p.x - o.x, dz = p.z - o.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r || d2 < 1e-6) return false;
  const d = Math.sqrt(d2);
  p.x = o.x + (dx / d) * r;
  p.z = o.z + (dz / d) * r;
  return true;
}
