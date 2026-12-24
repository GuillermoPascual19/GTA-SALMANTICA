import * as THREE from 'three';
import { CARS, carGeometry, carMaterial, wheelGeometry, type CarModel } from './models';
import { GRAVITY, Spring, nearestOnSpine, pushOut, substeps, wrapAngle, type Collider, type Contact, type Obstacle } from './physics';
import { inertiaOf, massOf } from './shove';
import { groundNormal, surfaceAt, waterLevel } from './terrain';
import { currentAt, shoreDistance } from './water';

export interface DriveInput {
  throttle: number; // -1 (frenar / marcha atrás) .. 1
  steer: number; // -1 (izquierda) .. 1 (derecha)
  handbrake: boolean;
}

const HALF_LEN = 1.8; // del centro a cada eje (para medir la pendiente)
const HALF_W = 0.8; // del centro a cada rueda (para medir el peralte)
const MAX_STEER = 0.6; // rad
// Entre el simulador y la recreativa: el coche pesa y avisa antes de irse, pero perdona.
const ACCEL = 6.4; // m/s² saliendo de parado; cae al acercarse a la punta
const BRAKE = 10.5; // m/s²
const REVERSE_MAX = 8;
const ENGINE_BRAKE = 0.8; // m/s²: sin pisar nada el motor retiene (como en una marcha larga)
const AERO = 0.0012; // 1/m, resistencia del aire (cuadrática)
const ROLLING = 0.15; // m/s², rodadura
const HOLD = 1.5; // m/s²: parado y sin acelerar, el freno aguanta cuestas de hasta ~15 %
// Neumáticos: cada eje agarra según su ángulo de deriva. La fuerza sube hasta el pico, y pasado este cae poco a poco.
const GRIP_F = 1.24; // μ delante
const GRIP_R = 1.36; // μ detrás: algo más, para que al forzar se abra de morro antes que irse de culo
const PEAK = 0.13; // rad de deriva con el agarre máximo
const LOOSE = 0.5; // rad a partir de los que ya solo resbala
const SLIDING = 0.8; // parte del agarre que queda resbalando
const HANDBRAKE = 5; // m/s²
const HANDBRAKE_GRIP = 0.42; // lo que agarra la trasera con el freno de mano echado
const POWER_SLIDE = 0.86; // con gas a fondo, una trasera que ya resbala tarda más en agarrar
const TRANSFER = 0.0045; // reparto de peso entre ejes por cada m/s² al frenar o acelerar
// Ayudas, para jugar con teclado
const CASTER = 0.62; // las ruedas delanteras contravolantean solas parte del derrape
const SAFE_SLIP = 0.32; // rad que se puede cruzar sin que el coche ayude a enderezar (con gas, el doble)
const DAMAGE_FROM = 6; // m/s: por debajo, un golpe no estropea nada
const RESTITUTION = 0.1; // rebote contra paredes y coches
const WALL_FRICTION = 0.12; // la chapa resbala por la fachada: rozar una pared no clava el coche
const HEFT = 1.15; // el coche del jugador empuja un poco más de lo que pesa
const LAUNCH = 2.5; // m/s: el coche despega si el suelo cae así de más rápido que él (los quiebros suaves de la rejilla del relieve no lo hacen botar)
// Agua: frena, el coche flota unos segundos con el morro caído, se inunda y se hunde
const STALL = 0.55; // m de agua a los que se cala el motor
const FLOAT = 0.7; // m que se hunde un coche estanco antes de flotar
const FLOOD = 1.8; // s que tarda en llenarse
const DROWNED = 4; // s con el motor bajo el agua hasta darlo por perdido
const WATER_DAMAGE = 35;
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
/** Curva del neumático: agarre (0 a 1) según el ángulo de deriva. */
function tyre(slip: number) {
  const x = slip / PEAK;
  if (x < 1) return x * (1.5 - 0.5 * x * x);
  return 1 - (1 - SLIDING) * Math.min(1, (slip - PEAK) / (LOOSE - PEAK));
}
const OFF: DriveInput = { throttle: 0, steer: 0, handbrake: false };
export const PLAYER_HEFT = HEFT;
const PLAYER_COLOR = '#b5452b'; // el rojo teja de la marca, para distinguir tu coche

/**
 * Coche del jugador con física propia: inercia (velocidad como vector), neumáticos por ejes que pierden agarre poco a poco (el freno
 * de mano suelta la trasera), gravedad en las cuestas reales, saltos en los cambios de
 * rasante, choques que rebotan y deslizan, y una suspensión de muelles que cabecea al frenar y se inclina en
 * las curvas. Reutiliza la geometría del tráfico; solo cambia el material para teñir la carrocería.
 */
export class PlayerCar {
  readonly mesh = new THREE.Group();
  /** Carrocería: se inclina con la suspensión y las ruedas se quedan en el suelo. */
  readonly body = new THREE.Group();
  model: CarModel = 'utilitario';
  /** Estado: 100 nuevo, 0 averiado (el motor no tira). */
  health = 100;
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
  /** Último roce o golpe: dónde y con cuánta velocidad se rozaba (m/s). Para las chispas. */
  readonly scrape = { x: 0, z: 0, v: 0 };
  /** Gana más en cada choque (el jugador); la policía pesa lo que pesa. */
  heft = 1;
  /** Metros de agua por encima de los bajos (0 en seco). */
  wet = 0;
  private soak = 0; // segundos con el motor bajo el agua
  /** Último sitio llano y seco lejos de la orilla: ahí se devuelve el coche si se hunde. */
  private readonly safe = new THREE.Vector3();
  private readonly current = { x: 0, z: 0 };
  private steer = 0;
  private wheel = 0; // ángulo real de las ruedas delanteras (izquierda positivo)
  private lastFloor = 0;
  private lastVy = 0;
  private accel = 0; // aceleración longitudinal del último paso, para la suspensión
  private pitch = 0;
  private roll = 0;
  private readonly heave = new Spring(90, 0.35);
  private readonly sPitch = new Spring(60, 0.45);
  private readonly sRoll = new Spring(60, 0.45);
  private readonly material = carMaterial();
  private wheels: THREE.Mesh[] = [];
  private roll4 = 0;
  private scraped = 0;
  private locked = 0;
  private spinning = 0;
  /** Círculos de colisión a lo largo del coche y su radio. */
  private ks: number[] = [1.25, -1.25];
  private radius = 1;
  private readonly front = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly hit: Contact = { nx: 0, nz: 0, depth: 0 };

  constructor(private readonly maxSpeed: number) {
    this.mesh.add(this.body);
    this.build('utilitario', PLAYER_COLOR);
    this.mesh.visible = false;
  }

  /** Monta el modelo: la carrocería (instancia única, para teñir solo la chapa) y las cuatro ruedas sueltas. */
  private build(model: CarModel, color: string) {
    this.model = model;
    const c = CARS[model], old = [...this.wheels];
    for (const o of this.body.children.filter((q) => q instanceof THREE.InstancedMesh)) { this.body.remove(o); (o as THREE.InstancedMesh).dispose(); }
    for (const w of old) this.mesh.remove(w);
    const shell = new THREE.InstancedMesh(carGeometry(model, false), this.material, 1);
    shell.setMatrixAt(0, new THREE.Matrix4());
    shell.setColorAt(0, new THREE.Color(color));
    shell.castShadow = true;
    shell.frustumCulled = false;
    this.body.add(shell);
    this.wheels = [c.L / 2 - c.front, c.L / 2 - c.front - c.wb].flatMap((z) => ([1, -1] as const).map((side) => {
      const w = new THREE.Mesh(wheelGeometry(model, side), this.material);
      w.position.set(side * (c.W / 2 + 0.012 - c.wheel * 0.31), c.wheel, z);
      w.rotation.order = 'YXZ';
      w.castShadow = true;
      this.mesh.add(w);
      return w;
    }));
    // en los coches corrientes salen los dos círculos de siempre; en los largos, los que hagan falta
    this.radius = c.W / 2 + 0.1;
    const half = Math.max(0.2, c.L / 2 - this.radius + 0.12), n = Math.max(2, Math.ceil((2 * half) / 2.6) + 1);
    this.ks = Array.from({ length: n }, (_, i) => half - (i * 2 * half) / (n - 1));
  }

  get spec() { return CARS[this.model]; }
  /** Tal y como lo ven los demás coches y los peatones. */
  get obstacle(): Obstacle {
    const half = this.spec.L / 2, wide = this.spec.W / 2, mass = massOf(this.spec) * this.heft;
    return {
      x: this.pos.x, z: this.pos.z, yaw: this.yaw, v: this.speed, half, wide, vx: this.vel.x, vz: this.vel.z, mass, ref: this,
      push: (jx, jz, x, z) => {
        this.vel.x += jx / mass;
        this.vel.z += jz / mass;
        this.yawRate = clamp(this.yawRate + (((z - this.pos.z) * jx - (x - this.pos.x) * jz) / (mass * inertiaOf(half, wide))) * 0.4, 2);
        this.crash((Math.hypot(jx, jz) / mass) * 0.7); // que te embistan estropea menos que embestir
      },
    };
  }
  /** Aceleración longitudinal (m/s²): la cámara se queda atrás o se echa encima. */
  get push() { return this.accel; }
  /** Las dos ruedas traseras: donde quedan las marcas. */
  rearWheels() {
    const s = this.spec, back = s.L / 2 - s.front - s.wb, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), w = s.W / 2 - 0.12;
    return [1, -1].map((k) => ({ x: this.pos.x + fx * back + fz * w * k, z: this.pos.z + fz * back - fx * w * k }));
  }
  /** Agarre de las ruedas traseras: 0 ruedan, 1 patinan del todo (marcas en el suelo, humo y chirrido). */
  get skid() {
    if (!this.grounded || this.wet > 0) return 0;
    return Math.min(1, Math.max(this.drift * Math.min(1, Math.abs(this.slip) / 3), this.locked, this.spinning));
  }
  get threat() { return { x: this.pos.x, z: this.pos.z, y: this.pos.y, vx: this.vel.x, vz: this.vel.z, yaw: this.yaw, ks: this.ks, r: this.radius + 0.5 }; }

  /** Pasa por el taller: como nuevo y de otro color. */
  repair(color: string) { this.health = 100; this.build(this.model, color); this.sync(); }

  private crash(v: number) {
    this.impact = Math.max(this.impact, v);
    if (v > DAMAGE_FROM) this.health = Math.max(0, this.health - (v - DAMAGE_FROM) * 0.9);
  }

  get kmh() { return Math.round(Math.hypot(this.vel.x, this.vel.z) * 3.6); }
  /** El agua ha calado el motor. */
  get stalled() { return this.wet > STALL; }
  /** Hundido sin remedio: hay que sacarlo (`rescue`). */
  get drowned() { return this.soak > DROWNED; }
  get placed() { return this.mesh.visible; }

  place(x: number, z: number, yaw: number, color = PLAYER_COLOR, model: CarModel = 'utilitario') {
    this.build(model, color);
    this.health = 100;
    this.pos.set(x, surfaceAt(x, z), z);
    this.safe.copy(this.pos);
    this.settle(yaw);
    this.mesh.visible = true;
  }

  /** Saca el coche del agua: lo deja en el último sitio seco, de espaldas a ella y con el motor tocado. */
  rescue() {
    const yaw = Math.atan2(this.safe.x - this.pos.x, this.safe.z - this.pos.z);
    this.pos.copy(this.safe);
    this.health = Math.max(Math.min(this.health, 20), this.health - WATER_DAMAGE);
    this.settle(yaw);
  }

  /** Parado en `pos`, mirando a `yaw`. */
  private settle(yaw: number) {
    this.lastFloor = this.pos.y;
    this.lastVy = 0;
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.speed = this.steer = this.yawRate = this.slip = this.drift = this.impact = this.accel = this.wet = this.soak = 0;
    this.grounded = true;
    this.wheel = 0;
    this.heave.reset(); this.sPitch.reset(); this.sRoll.reset();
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
    const x = this.pos.x + Math.cos(this.yaw) * (this.spec.W / 2 + 0.75) + Math.sin(this.yaw) * 0.3, z = this.pos.z - Math.sin(this.yaw) * (this.spec.W / 2 + 0.75) + Math.cos(this.yaw) * 0.3;
    return out.set(x, surfaceAt(x, z, this.pos.y + 0.6), z);
  }

  update(dt: number, input: DriveInput, collider: Collider, obstacles: Obstacle[]) {
    const { n, h } = substeps(dt);
    for (let i = 0; i < n; i++) this.step(h, this.stalled ? OFF : input, collider, obstacles);
    const p = this.pos;
    if (this.grounded && this.wet === 0 && Math.hypot(p.x - this.safe.x, p.z - this.safe.z) > 2 && shoreDistance(p.x, p.z) > 6 && groundNormal(p.x, p.z)[1] > 0.993) this.safe.copy(p);
    this.impact = Math.max(0, this.impact - dt * 8);
    this.scrape.v = this.scraped;
    this.scraped = 0;
    this.roll4 = (this.roll4 + (this.speed * dt) / this.spec.wheel) % (Math.PI * 2);
    this.orient(dt);
    this.sync();
  }

  private step(h: number, input: DriveInput, collider: Collider, obstacles: Obstacle[]) {
    const p = this.pos, v = this.vel;
    const reach = p.y + 0.6; // superficie que alcanzan las ruedas (no el tablero de un puente que pasa por encima)
    const fx0 = Math.sin(this.yaw), fz0 = Math.cos(this.yaw);
    const vf0 = v.x * fx0 + v.z * fz0;

    // dirección: a tope pide justo lo que aguantan las ruedas a esa velocidad, y suelta más rápido de lo que gira
    const wb = this.spec.wb, half = wb / 2, speed0 = Math.max(1, Math.abs(vf0));
    const steerLimit = Math.min(MAX_STEER, PEAK * 1.15 + Math.atan((wb * GRIP_F * GRAVITY) / (speed0 * speed0)));
    const back = Math.abs(input.steer) < 0.05 || input.steer * this.steer < 0;
    this.steer += (input.steer * steerLimit - this.steer) * Math.min(1, h * (back ? 8 : 4.6));
    // hacia dónde va el eje delantero respecto al morro: las ruedas tienden a seguirlo
    const vl0 = v.x * fz0 - v.z * fx0;
    const drag = vf0 > 4 ? Math.atan2(vl0, vf0) : 0;
    this.wheel = Math.max(-MAX_STEER, Math.min(MAX_STEER, -this.steer + drag * CASTER));

    if (this.grounded) {
      const inertia = inertiaOf(this.spec.L / 2, this.spec.W / 2), arm = 1 + (half * half) / inertia;
      const shift = Math.max(-0.12, Math.min(0.12, this.accel * TRANSFER));
      const cs = Math.cos(this.wheel), sn = Math.sin(this.wheel);
      // velocidad de cada eje de través a sus ruedas, y a lo largo
      const nose = vl0 + half * this.yawRate, tail = vl0 - half * this.yawRate;
      const sideF = nose * cs - vf0 * sn, alongF = Math.abs(vf0 * cs + nose * sn);
      const slipR = Math.atan2(Math.abs(tail), Math.max(0.5, Math.abs(vf0)));
      const gripF = GRIP_F * (1 - shift) * tyre(Math.atan2(Math.abs(sideF), Math.max(0.5, alongF)));
      const loose = input.handbrake ? HANDBRAKE_GRIP : input.throttle > 0.5 && slipR > PEAK * 1.5 ? POWER_SLIDE : 1;
      const gripR = GRIP_R * (1 + shift) * tyre(slipR) * loose;
      // la fuerza nunca pasa de la que pararía el eje en este paso: así a poca velocidad rueda sin temblar
      const push = (side: number, grip: number) => -Math.sign(side) * Math.min(grip * GRAVITY * 0.5, (Math.abs(side) * 0.55) / (arm * h));
      const ff = push(sideF, gripF), fr = push(tail, gripR);
      const lat = ff * cs + fr, lon = -ff * sn;
      v.x += (fz0 * lat + fx0 * lon) * h;
      v.z += (-fx0 * lat + fz0 * lon) * h;
      this.yawRate += ((half * (ff * cs - fr)) / inertia) * h;
      this.yawRate *= 1 - Math.min(1, h * 0.6);
      // muy cruzado y sin freno de mano, el coche ayuda a enderezar en vez de acabar en trompo
      const beta = vf0 > 3 ? -Math.atan2(vl0, vf0) : 0, safe = input.throttle > 0.5 && Math.abs(input.steer) > 0.2 ? SAFE_SLIP * 2 : SAFE_SLIP;
      if (!input.handbrake && Math.abs(beta) > safe) this.yawRate -= Math.sign(beta) * (Math.abs(beta) - safe) * 14 * h;
      const slide = Math.abs(vf0) + Math.abs(tail) > 4 ? Math.min(1, Math.max(0, (slipR - PEAK * 1.4) / 0.25)) : 0;
      this.drift += (slide - this.drift) * Math.min(1, h * 12);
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
      const top = this.maxSpeed * this.spec.top;
      if (input.throttle > 0) a += (vf < -0.5 ? BRAKE : this.health > 0 ? ACCEL * this.spec.pep * (this.health < 35 ? 0.7 : 1) * (1 - 0.82 * Math.min(1, Math.max(0, vf) / top) ** 1.6) : 0) * input.throttle;
      else if (input.throttle < 0) a -= (vf > 0.5 ? BRAKE : ACCEL * 0.6) * -input.throttle;
      if (input.handbrake) a -= Math.sign(vf) * HANDBRAKE;
      a -= Math.sign(vf) * (ROLLING + (input.throttle === 0 ? ENGINE_BRAKE + Math.abs(vf) * 0.04 : 0)) + AERO * vf * Math.abs(vf);
      // las resistencias frenan, no empujan hacia atrás: no pueden invertir el sentido de la marcha
      if (input.throttle === 0 && !input.handbrake && Math.abs(vf) < Math.abs(a * h)) a = -vf / h;
      a += gF;
      // parado y sin pedal, el freno aguanta en las cuestas suaves (en las fuertes el coche se va)
      if (input.throttle === 0 && Math.abs(vf) < 0.3 && Math.abs(gF) < HOLD) { a = 0; vf = 0; }

      vf += a * h;
      vf = Math.min(vf, top);
      if (vf < -REVERSE_MAX && input.throttle < 0) vf = -REVERSE_MAX;
      this.accel = a;
      // ruedas traseras bloqueadas por el freno de mano (con gas y parado, quema rueda)
      this.locked = input.handbrake && vf > 4 ? 0.7 : 0;
      this.spinning = input.handbrake && input.throttle > 0.9 && Math.abs(vf) < 4 && this.health > 0 ? 0.9 : 0;
      vl += gL * h; // los neumáticos ya se oponen a esto en el paso siguiente

      v.x = fx * vf + lx * vl;
      v.z = fz * vf + lz * vl;
    } else {
      this.accel = this.locked = this.spinning = 0;
    }
    this.speed = vf;
    this.slip = vl;

    // --- integrar ---
    v.y -= GRAVITY * h;
    this.swim(h);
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
        this.crash(-v.y * 0.4);
      }
      p.y = floor;
      v.y = gv;
      this.lastVy = gv;
      this.grounded = true;
    }
  }

  /** Empuje, resistencia y corriente del agua. Sobre un puente no hay nada que hacer: el agua queda por debajo. */
  private swim(h: number) {
    const v = this.vel, sub = (this.wet = Math.max(0, waterLevel(this.pos.x, this.pos.z) - this.pos.y));
    this.soak = sub > STALL ? this.soak + h : Math.max(0, this.soak - h);
    if (sub === 0) return;
    const part = Math.min(1, sub), flood = Math.min(1, this.soak / FLOOD);
    // lleno de agua sigue pesando menos que en el aire: baja despacio
    const lift = Math.min(1.5, sub / FLOAT) * (1 - flood) + 0.7 * flood * part;
    if (lift > 1) this.grounded = false;
    v.y += (GRAVITY * lift - v.y * 2.5 * part) * h;
    const c = currentAt(this.pos.x, this.pos.z, this.current), rx = v.x - c.x, rz = v.z - c.z;
    const k = Math.min(1, part * (0.4 + 0.22 * Math.hypot(rx, rz)) * h);
    v.x -= rx * k;
    v.z -= rz * k;
    this.yawRate *= 1 - Math.min(1, h * 2 * part);
  }

  /** Paredes (rebote + deslizamiento + giro por el golpe) y coches del tráfico. */
  private collide(collider: Collider, obstacles: Obstacle[]) {
    const p = this.pos, v = this.vel, c = this.hit;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    for (const k of this.ks) {
      const cx = p.x + fx * k, cz = p.z + fz * k;
      const pt = k > 0 ? this.front : this.back;
      pt.set(cx, 0, cz);
      let hit = collider.resolve(pt, this.radius, p.y + 0.2, p.y + 1.5, true);
      if (hit) { c.nx = collider.contact.nx; c.nz = collider.contact.nz; }
      let ovx = 0, ovz = 0, other: Obstacle | null = null;
      for (const o of obstacles) {
        const s = nearestOnSpine(pt, o);
        if (pushOut(pt, s, s.r + this.radius, c) > 0) {
          hit = true;
          ovx = o.vx ?? Math.sin(o.yaw) * o.v;
          ovz = o.vz ?? Math.cos(o.yaw) * o.v;
          other = o;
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
      // contra algo que se mueve el golpe se reparte según las masas; contra algo fijo se lo lleva todo este coche
      const mass = massOf(this.spec) * this.heft, m2 = other?.push ? other.mass ?? 1 : Infinity;
      const jn = (-(1 + RESTITUTION) * vn) / (1 + mass / m2);
      const tx = rvx - vn * c.nx, tz = rvz - vn * c.nz;
      const tl = Math.hypot(tx, tz);
      const jt = tl > 1e-6 ? Math.min(tl, WALL_FRICTION * jn) / tl : 0;
      const jx = jn * c.nx - tx * jt, jz = jn * c.nz - tz * jt;
      v.x += jx;
      v.z += jz;
      // par: un golpe en el morro o en el maletero hace girar el coche
      const rx = fx * k, rz = fz * k;
      this.yawRate = clamp(this.yawRate + (rz * jx - rx * jz) / inertiaOf(this.spec.L / 2, this.spec.W / 2) * 0.35, 2);
      // de refilón, el morro se endereza a lo largo de la pared en vez de quedarse enganchado
      const v2 = Math.hypot(rvx, rvz);
      if (!other?.push && tl > 4 && -vn < v2 * 0.6 && k > 0 && v.x * fx + v.z * fz > 0) {
        this.yaw += wrapAngle(Math.atan2(tx, tz) - this.yaw) * Math.min(1, 0.05 + -vn * 0.01);
      }
      const px = pt.x - c.nx * this.radius, pz = pt.z - c.nz * this.radius;
      if (tl > this.scraped) { this.scraped = tl; this.scrape.x = px; this.scrape.z = pz; }
      other?.push?.(-jx * mass, -jz * mass, px, pz);
      this.crash(jn);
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
    } else if (this.wet > 0) {
      // flotando pesa el motor: se va de morro según se llena
      pitch = 0.08 + 0.3 * Math.min(1, this.soak / FLOOD);
      roll = 0;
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
    this.sPitch.step(clamp(-this.accel * 0.005, 0.055), dt);
    this.sRoll.step(clamp(lat * 0.0062, 0.08), dt);
    this.heave.step(0, dt);
  }

  /** Impide que el personaje a pie atraviese el coche aparcado. */
  blockWalker(p: THREE.Vector3) {
    const s = nearestOnSpine(p, this.obstacle);
    pushOut(p, s, s.r + 0.35);
  }

  private sync() {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.body.position.y = Math.max(-0.12, Math.min(0.12, this.heave.x));
    this.body.rotation.set(this.sPitch.x, 0, this.sRoll.x);
    this.wheels.forEach((w, i) => w.rotation.set(this.roll4, i < 2 ? this.wheel : 0, 0));
  }
}
