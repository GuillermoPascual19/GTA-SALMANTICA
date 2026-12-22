import * as THREE from 'three';
import { carGeometry } from './models';
import { GRAVITY, Spring, pushOut, substeps, wrapAngle, type Collider, type Contact } from './physics';
import { surfaceAt } from './terrain';

export interface DriveInput {
  throttle: number; // -1 (frenar / marcha atrás) .. 1
  steer: number; // -1 (izquierda) .. 1 (derecha)
  handbrake: boolean;
}

/** Coche del tráfico tal y como lo ve la física del jugador: posición, rumbo y velocidad. */
export interface Obstacle { x: number; z: number; yaw: number; v: number }

const WHEELBASE = 2.7;
const HALF_LEN = 1.8; // del centro a cada eje (para medir la pendiente)
const HALF_W = 0.8; // del centro a cada rueda (para medir el peralte)
const MAX_STEER = 0.6; // rad
const ACCEL = 6.5; // m/s² con el pedal a fondo
const BRAKE = 14; // m/s² (≈ 1,4 g, frenada fuerte con ABS)
const REVERSE_MAX = 6;
const ENGINE_BRAKE = 0.8; // m/s²: sin pisar nada el motor retiene (como en una marcha larga)
const AERO = 0.0012; // 1/m, resistencia del aire (cuadrática)
const ROLLING = 0.15; // m/s², rodadura
const HOLD = 1.5; // m/s²: parado y sin acelerar, el freno aguanta cuestas de hasta ~15 %
const GRIP = 1.0; // adherencia lateral (μ) con las ruedas rodando
// Derrape: el conductor manda sobre el ángulo del coche respecto a su trayectoria, no sobre las ruedas. Dejarlo
// en manos del rozamiento puro cruzaba el coche a 90° en medio segundo, sin control ni velocidad.
const DRIFT_MIN = 5; // m/s: por debajo, el freno de mano solo frena
const DRIFT_ANGLE = 0.7; // rad (≈ 40°) que se cruza con el volante a tope
const DRIFT_RESPONSE = 5; // 1/s, lo rápido que se cruza y se contravolantea
const DRIFT_TURN = 1.7; // 1/s: la trayectoria gira hacia el morro en proporción al ángulo
const DRIFT_LAT = 15; // m/s², tope de aceleración lateral derrapando
const DRIFT_SCRUB = 5.5; // m/s² que se comen los neumáticos con el coche atravesado del todo
const RECOVER = 1.2; // adherencia extra (μ) al salir del derrape, para que el coche se enderece enseguida
const HANDBRAKE = 9; // m/s² en línea recta
const HANDBRAKE_DRIFT = 2.5; // derrapando frena poco: se conserva la inercia
const HALF = 1.25; // distancia del centro a los círculos de colisión delantero y trasero
const RADIUS = 1.0;
const RESTITUTION = 0.2; // rebote contra paredes y coches
const WALL_FRICTION = 0.12; // la chapa resbala por la fachada: rozar una pared no clava el coche
const YAW_INERTIA = 1.75; // (largo² + ancho²) / 12 de una caja de 4,2 × 1,8 m, por unidad de masa
const LAUNCH = 2.5; // m/s: el coche despega si el suelo cae así de más rápido que él (los quiebros suaves de la rejilla del relieve no lo hacen botar)
const PLAYER_COLOR = '#b5452b'; // el rojo teja de la marca, para distinguir tu coche

/**
 * Coche del jugador con física propia: inercia (velocidad como vector), adherencia limitada, derrapes (freno
 * de mano, o freno a fondo girando; se sostienen con gas y volante), gravedad en las cuestas reales, saltos en los cambios de
 * rasante, choques que rebotan y deslizan, y una suspensión de muelles que cabecea al frenar y se inclina en
 * las curvas. Reutiliza la geometría del tráfico; solo cambia el material para teñir la carrocería.
 */
export class PlayerCar {
  readonly mesh: THREE.Mesh;
  readonly pos = new THREE.Vector3();
  /** Velocidad en el mundo (m/s). */
  readonly vel = new THREE.Vector3();
  yaw = 0;
  yawRate = 0;
  /** Velocidad hacia delante (negativa en marcha atrás). */
  speed = 0;
  /** Velocidad lateral: distinta de cero cuando el coche derrapa. */
  slip = 0;
  /** Cuánto está derrapando: 0 agarrado, 1 derrape completo. */
  drift = 0;
  grounded = true;
  /** Fuerza del último golpe (m/s), decae sola: sirve para sacudir la cámara. */
  impact = 0;
  private steer = 0;
  private recovering = false; // acaba de soltar un derrape y aún va algo cruzado
  private lastFloor = 0;
  private lastVy = 0;
  private accel = 0; // aceleración longitudinal del último paso, para la suspensión
  private pitch = 0;
  private roll = 0;
  private readonly heave = new Spring(90, 0.35);
  private readonly sPitch = new Spring(60, 0.45);
  private readonly sRoll = new Spring(60, 0.45);
  private readonly material: THREE.MeshLambertMaterial;
  private readonly front = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly hit: Contact = { nx: 0, nz: 0, depth: 0 };

  constructor(private readonly maxSpeed: number) {
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, color: PLAYER_COLOR });
    this.mesh = new THREE.Mesh(carGeometry(), this.material);
    this.mesh.castShadow = true;
    this.mesh.visible = false;
  }

  get kmh() { return Math.round(Math.hypot(this.vel.x, this.vel.z) * 3.6); }
  get placed() { return this.mesh.visible; }

  place(x: number, z: number, yaw: number, color = PLAYER_COLOR) {
    this.pos.set(x, surfaceAt(x, z), z);
    this.lastFloor = this.pos.y;
    this.lastVy = 0;
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.speed = this.steer = this.yawRate = this.slip = this.drift = this.impact = this.accel = 0;
    this.grounded = true;
    this.recovering = false;
    this.heave.reset(); this.sPitch.reset(); this.sRoll.reset();
    this.material.color.set(color);
    this.mesh.visible = true;
    this.orient(1);
    this.sync();
  }

  /** Golpe contra algo ligero (un peatón): pierde `dv` m/s de velocidad, cabecea un poco y sacude la cámara. */
  bump(dv: number, impact: number) {
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (v > 1e-6) {
      const k = Math.max(0, v - dv) / v;
      this.vel.x *= k; this.vel.z *= k;
      this.speed *= k;
    }
    this.sPitch.kick(dv * 0.4); // morro abajo, como en una frenada brusca
    this.heave.kick(dv * 0.1);
    this.impact = Math.max(this.impact, impact);
  }

  /** Punto junto a la puerta del conductor (lado izquierdo) para bajarse. */
  doorPoint(out: THREE.Vector3) {
    const x = this.pos.x + Math.cos(this.yaw) * 1.7, z = this.pos.z - Math.sin(this.yaw) * 1.7;
    return out.set(x, surfaceAt(x, z, this.pos.y + 0.6), z);
  }

  update(dt: number, input: DriveInput, collider: Collider, obstacles: Obstacle[]) {
    const { n, h } = substeps(dt);
    for (let i = 0; i < n; i++) this.step(h, input, collider, obstacles);
    this.impact = Math.max(0, this.impact - dt * 8);
    this.orient(dt);
    this.sync();
  }

  private step(h: number, input: DriveInput, collider: Collider, obstacles: Obstacle[]) {
    const p = this.pos, v = this.vel;
    const reach = p.y + 0.6; // superficie que alcanzan las ruedas (no el tablero de un puente que pasa por encima)
    const fx0 = Math.sin(this.yaw), fz0 = Math.cos(this.yaw);
    const vf0 = v.x * fx0 + v.z * fz0;

    // dirección: menos giro cuanto más rápido, y vuelve al centro sola
    const steerLimit = MAX_STEER / (1 + Math.abs(vf0) * 0.06);
    this.steer += (input.steer * steerLimit - this.steer) * Math.min(1, h * 6);

    if (this.grounded) {
      // --- giro: el chasis rota hacia donde mandan las ruedas ---
      let want = -(vf0 / WHEELBASE) * Math.tan(this.steer);
      // con las ruedas agarrando, el giro no puede pedir más aceleración lateral de la que dan (μ·g):
      // entrar pasado en una curva abre la trazada
      const cap = (GRIP * GRAVITY * 1.2) / Math.max(1, Math.abs(vf0));
      want = Math.max(-cap, Math.min(cap, want));

      // --- derrape: `beta` es el ángulo del morro respecto a la trayectoria ---
      const hv = Math.hypot(v.x, v.z);
      const beta = hv > 1 ? wrapAngle(this.yaw - Math.atan2(v.x, v.z)) : 0;
      this.updateDrift(h, input, vf0, beta);
      if (this.drift > 0) {
        const lim = DRIFT_LAT / Math.max(1, hv);
        const turn = Math.max(-lim, Math.min(lim, beta * DRIFT_TURN)) * this.drift;
        const target = -(this.steer / steerLimit) * DRIFT_ANGLE;
        const rate = turn + Math.max(-2.5, Math.min(2.5, (target - beta) * DRIFT_RESPONSE));
        want += (rate - want) * this.drift;
        // la trayectoria se curva hacia el morro sin perder velocidad
        const c = Math.cos(turn * h), sn = Math.sin(turn * h), vx = v.x;
        v.x = vx * c + v.z * sn;
        v.z = v.z * c - vx * sn;
      }
      this.yawRate += (want - this.yawRate) * Math.min(1, h * (8 + 6 * this.drift));
    } else {
      this.yawRate *= 1 - Math.min(1, h * 0.5); // en el aire conserva el giro que llevaba
    }
    this.yaw += this.yawRate * h;

    // ejes del coche ya girado; la velocidad sigue en el mundo: lo que no gire con él es deslizamiento
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const lx = fz, lz = -fx; // izquierda
    let vf = v.x * fx + v.z * fz;
    let vl = v.x * lx + v.z * lz;

    if (this.grounded) {
      // --- pendiente real bajo los ejes y bajo las ruedas: la gravedad empuja cuesta abajo ---
      const gradeF = (surfaceAt(p.x + fx * HALF_LEN, p.z + fz * HALF_LEN, reach) - surfaceAt(p.x - fx * HALF_LEN, p.z - fz * HALF_LEN, reach)) / (2 * HALF_LEN);
      const gradeL = (surfaceAt(p.x + lx * HALF_W, p.z + lz * HALF_W, reach) - surfaceAt(p.x - lx * HALF_W, p.z - lz * HALF_W, reach)) / (2 * HALF_W);
      const gF = -GRAVITY * gradeF / Math.sqrt(1 + gradeF * gradeF);
      const gL = -GRAVITY * gradeL / Math.sqrt(1 + gradeL * gradeL);

      let a = 0;
      if (input.throttle > 0) a += (vf < -0.5 ? BRAKE : ACCEL) * input.throttle;
      else if (input.throttle < 0) a -= (vf > 0.5 ? BRAKE : ACCEL * 0.6) * -input.throttle;
      if (input.handbrake) a -= Math.sign(vf) * (HANDBRAKE + (HANDBRAKE_DRIFT - HANDBRAKE) * this.drift);
      a -= Math.sign(vf) * (ROLLING + (input.throttle === 0 ? ENGINE_BRAKE + Math.abs(vf) * 0.04 : 0)) + AERO * vf * Math.abs(vf);
      // las resistencias frenan, no empujan hacia atrás: no pueden invertir el sentido de la marcha
      if (input.throttle === 0 && !input.handbrake && Math.abs(vf) < Math.abs(a * h)) a = -vf / h;
      a += gF;
      // parado y sin pedal, el freno aguanta en las cuestas suaves (en las fuertes el coche se va)
      if (input.throttle === 0 && Math.abs(vf) < 0.3 && Math.abs(gF) < HOLD) { a = 0; vf = 0; }

      vf += a * h;
      if (vf > this.maxSpeed) vf = this.maxSpeed;
      if (vf < -REVERSE_MAX && input.throttle < 0) vf = -REVERSE_MAX;
      this.accel = a;

      // --- adherencia: los neumáticos solo pueden anular μ·g de velocidad lateral por segundo ---
      vl += gL * h;
      // (derrapando, el giro de la trayectoria ya hace ese papel y lo que queda es el arrastre de la goma)
      const grip = (GRIP * (1 - this.drift) + (this.recovering ? RECOVER : 0)) * GRAVITY * h;
      vl -= Math.max(-grip, Math.min(grip, vl));
      const total = Math.hypot(vf, vl);
      if (this.drift > 0 && total > 1e-6) {
        const k = Math.max(0, 1 - (DRIFT_SCRUB * this.drift * Math.abs(vl) / total * h) / total);
        vf *= k; vl *= k;
      }

      v.x = fx * vf + lx * vl;
      v.z = fz * vf + lz * vl;
    } else {
      this.accel = 0;
    }
    this.speed = vf;
    this.slip = vl;

    // --- integrar ---
    v.y -= GRAVITY * h;
    p.x += v.x * h;
    p.z += v.z * h;
    p.y += v.y * h;

    this.collide(collider, obstacles);

    // --- suelo: aterrizar, seguir el terreno o salir volando en un cambio de rasante ---
    const floor = surfaceAt(p.x, p.z, p.y + 0.6);
    // velocidad vertical que impone el suelo al avanzar por él (acotada: un escalón no es una rampa de salto)
    const hv = Math.hypot(v.x, v.z);
    const gv = Math.max(-hv, Math.min(hv * 0.6, (floor - this.lastFloor) / h));
    this.lastFloor = floor;
    if (this.grounded) {
      // sigue pegado salvo que el suelo "se caiga" más deprisa de lo que la gravedad puede seguir (rasante)
      // (se mira también el paso anterior: la cresta puede caer justo en medio de un paso y repartirse en dos)
      const before = Math.max(v.y, this.lastVy);
      this.lastVy = v.y;
      if (p.y - floor < 0.5 && gv >= before - LAUNCH) {
        p.y = floor;
        v.y = gv;
      } else {
        this.grounded = false;
      }
    } else if (p.y <= floor) {
      if (v.y < -2) {
        this.heave.kick(v.y * 0.35); // la suspensión absorbe el aterrizaje
        this.impact = Math.max(this.impact, -v.y * 0.4);
      }
      p.y = floor;
      v.y = gv;
      this.lastVy = gv;
      this.grounded = true;
    }
  }

  /**
   * El derrape empieza con el freno de mano (o el freno a fondo) y el volante girado, se mantiene con gas y
   * volante, y al soltar cualquiera de los dos las ruedas recuperan el agarre en menos de medio segundo.
   */
  private updateDrift(h: number, input: DriveInput, vf: number, beta: number) {
    const start = vf > DRIFT_MIN && Math.abs(input.steer) > 0.3
      && (input.handbrake || (input.throttle < -0.5 && Math.abs(input.steer) > 0.7 && vf > 10));
    const hold = vf > DRIFT_MIN * 0.7 && input.throttle > 0 && Math.abs(input.steer) > 0.2 && Math.abs(beta) > 0.12;
    if (start) this.drift = Math.min(1, this.drift + h * 6);
    else if (!hold) this.drift = Math.max(0, this.drift - h * 2.5);
    if (start || hold) this.recovering = false;
    else if (this.drift > 0) this.recovering = true;
    else if (Math.abs(beta) < 0.03) this.recovering = false;
  }

  /** Paredes (rebote + deslizamiento + giro por el golpe) y coches del tráfico. */
  private collide(collider: Collider, obstacles: Obstacle[]) {
    const p = this.pos, v = this.vel, c = this.hit;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    for (const k of [HALF, -HALF]) {
      const cx = p.x + fx * k, cz = p.z + fz * k;
      const pt = k > 0 ? this.front : this.back;
      pt.set(cx, 0, cz);
      let hit = collider.resolve(pt, RADIUS, p.y + 0.2, p.y + 1.5);
      if (hit) { c.nx = collider.contact.nx; c.nz = collider.contact.nz; }
      let ovx = 0, ovz = 0;
      for (const o of obstacles) {
        if (pushOut(pt, o, 2.0, c) > 0) {
          hit = true;
          ovx = Math.sin(o.yaw) * o.v;
          ovz = Math.cos(o.yaw) * o.v;
          o.v *= 0.3; // el otro coche también lo nota
        }
      }
      if (!hit) continue;
      // corrige la posición del centro con lo que se movió este extremo
      p.x += pt.x - cx;
      p.z += pt.z - cz;
      // impulso en el punto de contacto: rebota lo que va contra la normal, roza lo tangencial
      const rvx = v.x - ovx, rvz = v.z - ovz;
      const vn = rvx * c.nx + rvz * c.nz;
      if (vn >= 0) continue;
      const jn = -(1 + RESTITUTION) * vn;
      const tx = rvx - vn * c.nx, tz = rvz - vn * c.nz;
      const tl = Math.hypot(tx, tz);
      const jt = tl > 1e-6 ? Math.min(tl, WALL_FRICTION * jn) / tl : 0;
      const jx = jn * c.nx - tx * jt, jz = jn * c.nz - tz * jt;
      v.x += jx;
      v.z += jz;
      // par: un golpe en el morro o en el maletero hace girar el coche
      const rx = fx * k, rz = fz * k;
      this.yawRate = Math.max(-4, Math.min(4, this.yawRate + (rz * jx - rx * jz) / YAW_INERTIA * 0.5));
      this.impact = Math.max(this.impact, -vn);
    }
  }

  /** Inclinación de la carrocería: el terreno bajo las ruedas más la suspensión. */
  private orient(dt: number) {
    const p = this.pos, reach = p.y + 0.6;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), lx = fz, lz = -fx;
    let pitch: number, roll: number;
    if (this.grounded) {
      pitch = -Math.atan2(surfaceAt(p.x + fx * HALF_LEN, p.z + fz * HALF_LEN, reach) - surfaceAt(p.x - fx * HALF_LEN, p.z - fz * HALF_LEN, reach), 2 * HALF_LEN);
      roll = Math.atan2(surfaceAt(p.x + lx * HALF_W, p.z + lz * HALF_W, reach) - surfaceAt(p.x - lx * HALF_W, p.z - lz * HALF_W, reach), 2 * HALF_W);
    } else {
      // en el aire el morro sigue poco a poco la trayectoria
      pitch = -Math.atan2(this.vel.y, Math.max(1, Math.abs(this.speed))) * 0.6;
      roll = this.roll;
    }
    const k = Math.min(1, dt * (this.grounded ? 14 : 3));
    this.pitch += (pitch - this.pitch) * k;
    this.roll += (roll - this.roll) * k;
    // muelles: cabecea al frenar/acelerar y se inclina hacia fuera en las curvas
    const lat = this.speed * this.yawRate;
    this.sPitch.step(Math.max(-0.07, Math.min(0.07, -this.accel * 0.006)), dt);
    this.sRoll.step(Math.max(-0.08, Math.min(0.08, lat * 0.01)), dt);
    this.heave.step(0, dt);
  }

  /** Impide que el personaje a pie atraviese el coche aparcado. */
  blockWalker(p: THREE.Vector3) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    for (const k of [-HALF, 0, HALF]) pushOut(p, { x: this.pos.x + fx * k, z: this.pos.z + fz * k }, 1.3);
  }

  private sync() {
    this.mesh.position.set(this.pos.x, this.pos.y + Math.max(-0.25, Math.min(0.15, this.heave.x)), this.pos.z);
    this.mesh.rotation.set(this.pitch + this.sPitch.x, this.yaw, this.roll + this.sRoll.x, 'YXZ');
  }
}
