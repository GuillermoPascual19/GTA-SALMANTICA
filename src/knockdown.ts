import * as THREE from 'three';
import { GRAVITY, substeps, type Collider } from './physics';
import { surfaceAt } from './terrain';

/**
 * Atropellos: el peatón deja de seguir su acera y pasa a ser un cuerpo rígido sencillo (una cápsula de su
 * altura con el centro de masas a ~1 m del suelo) que sale lanzado, gira, bota, se arrastra por el suelo,
 * se queda tendido unos segundos y se levanta.
 *
 * Cifras de referencia (accidentología de atropellos con turismos, trayectoria de "proyección hacia delante"):
 * el peatón sale a ~0,8 veces la velocidad del coche, con poca componente vertical, y desliza por el
 * asfalto con μ ≈ 0,6–0,7. A 50 km/h acaba a unos 15–20 m del punto de impacto, que es lo que da esto.
 */

/** Velocidad mínima (m/s) del coche hacia el peatón para tirarlo; por debajo solo lo aparta (≈ 11 km/h). */
export const HIT_SPEED = 3;
/** Fracción de la velocidad del coche que se lleva el peatón. */
export const THROW = 0.8;
/** Rozamiento del cuerpo al arrastrarse por el suelo. */
export const SLIDE_MU = 0.65;
/** Masa relativa peatón / coche (75 kg / 1.300 kg): lo que frena el coche al golpear. */
export const MASS_RATIO = 0.055;

const COM = 1.0; // altura del centro de masas sobre los pies, en una persona de escala 1
const HEAD = 0.85; // del centro de masas a la coronilla
const THICK = 0.15; // medio grosor del cuerpo tumbado
const BOUNCE = 0.25;
const UP_TIME = 1.1; // segundos que tarda en ponerse de pie
const UP = new THREE.Vector3(0, 1, 0);

export type Phase = 'air' | 'down' | 'up' | 'done';

export interface Body {
  phase: Phase;
  /** Tiempo en la fase actual. */
  t: number;
  /** Escala de altura de la persona. */
  h: number;
  /** Centro de masas (en 'up', los pies). */
  readonly c: THREE.Vector3;
  readonly v: THREE.Vector3;
  /** Velocidad angular (rad/s, en el mundo). */
  readonly w: THREE.Vector3;
  readonly q: THREE.Quaternion;
  /** Segundos que se queda tendido. */
  downFor: number;
  /** Sigue tocando el coche desde el último golpe: no cuenta como otro atropello hasta que se separen. */
  touching: boolean;
  /** Fase de los brazos y piernas al agitarse. */
  flail: number;
  readonly q0: THREE.Quaternion;
  readonly q1: THREE.Quaternion;
}

const tmpV = new THREE.Vector3();
const tmpU = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();

/** Cuerpo de una persona de pie en (x, y, z) mirando hacia `yaw`. */
export function standingBody(x: number, y: number, z: number, yaw: number, h: number): Body {
  return {
    phase: 'air', t: 0, h, c: new THREE.Vector3(x, y + COM * h, z), v: new THREE.Vector3(), w: new THREE.Vector3(),
    q: new THREE.Quaternion().setFromAxisAngle(UP, yaw), downFor: 3, touching: false, flail: 0,
    q0: new THREE.Quaternion(), q1: new THREE.Quaternion(),
  };
}

/**
 * Velocidad (m/s) con la que el coche llega al cuerpo a lo largo de la normal (`nx`, `nz`), del coche al peatón.
 * Cuenta lo que ya se mueva el cuerpo: al que va volando delante del coche casi no se le vuelve a golpear.
 */
export function closingSpeed(b: Body | null, cvx: number, cvz: number, nx: number, nz: number) {
  return (cvx - (b ? b.v.x : 0)) * nx + (cvz - (b ? b.v.z : 0)) * nz;
}

/**
 * Golpe del coche. (`cvx`, `cvz`) es la velocidad del coche, (`nx`, `nz`) la normal del contacto (del coche al
 * peatón) y `vn` la velocidad de acercamiento (`closingSpeed`). `r` da la variación de cada atropello.
 */
export function strike(b: Body, cvx: number, cvz: number, nx: number, nz: number, vn: number, r: () => number) {
  // lo que se suma es la velocidad relativa: a un cuerpo que ya va volando se le empuja, no se le relanza
  cvx -= b.v.x; cvz -= b.v.z;
  const cv = Math.hypot(cvx, cvz) || 1;
  const dx = cvx / cv, dz = cvz / cv;
  b.phase = 'air';
  b.t = 0;
  b.touching = true;
  b.downFor = 2.5 + r() * 2.5;
  // hacia delante con el coche, algo hacia el lado del golpe, y un poco hacia arriba (las piernas van primero
  // y el cuerpo pivota sobre el capó)
  const along = nx * dx + nz * dz; // en un golpe de lado, la parte de la normal que no va con el coche
  const sx = (nx - dx * along) * vn * 0.3, sz = (nz - dz * along) * vn * 0.3;
  b.v.set(b.v.x + cvx * THROW + sx, Math.max(b.v.y, 0) + Math.min(6, 1 + vn * 0.12), b.v.z + cvz * THROW + sz);
  // las piernas salen hacia delante y la cabeza va hacia el coche: giro alrededor de d × arriba
  const spin = Math.min(14, vn * 0.7) * (0.7 + r() * 0.5);
  b.w.set(-dz * spin, (r() - 0.5) * vn * 0.4, dx * spin);
  // un centímetro arriba para que el primer paso no lo cuente ya como apoyado
  b.c.y += 0.01;
}

/** Eje "de los pies a la cabeza" del cuerpo. */
function axis(b: Body, out: THREE.Vector3) {
  return out.copy(UP).applyQuaternion(b.q);
}

/** Orientación tumbada más cercana a la actual: el eje del cuerpo, horizontal. */
function lying(b: Body, out: THREE.Quaternion) {
  const u = axis(b, tmpU);
  tmpV.set(u.x, 0, u.z);
  if (tmpV.lengthSq() < 1e-4) tmpV.set(b.v.x || 1, 0, b.v.z); // de pie del todo: cae hacia donde iba
  tmpV.normalize();
  return out.setFromUnitVectors(u, tmpV).multiply(b.q);
}

/** Altura del punto más bajo del cuerpo sobre el centro de masas (negativa). */
function lowest(b: Body) {
  const u = axis(b, tmpU);
  return Math.min(u.y * HEAD * b.h, -u.y * COM * b.h, 0) - THICK;
}

/** Suelo bajo el cuerpo (el tablero de un puente si cae encima, el suelo si va por debajo). */
const floor = (b: Body) => surfaceAt(b.c.x, b.c.z, b.c.y + 0.6);

/** Avanza la física del cuerpo `dt` segundos. Con `collider`, rebota en fachadas y pretiles. */
export function stepBody(b: Body, dt: number, collider?: Collider) {
  b.t += dt;
  if (b.phase === 'air') {
    const { n, h } = substeps(dt, 1 / 90);
    for (let i = 0; i < n && b.phase === 'air'; i++) air(b, h, collider);
    b.flail += dt * 13;
  } else if (b.phase === 'down') {
    // termina de acomodarse en el suelo y se queda quieto
    lying(b, tmpQ);
    b.q.slerp(tmpQ, Math.min(1, dt * 5));
    const g = floor(b) + THICK;
    b.c.y += (g - b.c.y) * Math.min(1, dt * 8);
    if (b.t >= b.downFor) getUp(b);
  } else if (b.phase === 'up') {
    const k = Math.min(1, b.t / UP_TIME);
    b.q.slerpQuaternions(b.q0, b.q1, k * k * (3 - 2 * k));
    b.c.y = surfaceAt(b.c.x, b.c.z, b.c.y + 0.6);
    if (k >= 1) b.phase = 'done';
  }
}

function air(b: Body, h: number, collider?: Collider) {
  const c = b.c, v = b.v;
  v.y -= GRAVITY * h;
  c.addScaledVector(v, h);
  const wl = b.w.length();
  if (wl > 1e-6) {
    tmpQ.setFromAxisAngle(tmpV.copy(b.w).divideScalar(wl), wl * h);
    b.q.premultiply(tmpQ).normalize();
  }

  if (collider) {
    const y0 = c.y + lowest(b), y1 = c.y + 0.6;
    if (collider.resolve(c, 0.35, y0, y1)) {
      const nx = collider.contact.nx, nz = collider.contact.nz;
      const vn = v.x * nx + v.z * nz;
      if (vn < 0) { v.x -= (1 + 0.3) * vn * nx; v.z -= (1 + 0.3) * vn * nz; }
      b.w.multiplyScalar(0.7);
    }
  }

  const g = floor(b);
  const low = c.y + lowest(b);
  // de subida no se pega al suelo; de bajada, a menos de 5 cm ya cuenta como apoyado (al girar hacia la
  // postura tumbada el punto más bajo sube, y sin esa holgura iría dando saltitos sin rozamiento)
  if (low > g + (v.y > 0.5 ? 0 : 0.05)) return;
  // apoyado: no atraviesa el suelo, bota poco, se arrastra con rozamiento y deja de dar vueltas
  if (v.y < -2) v.y = -v.y * BOUNCE;
  else if (v.y < 0.5) { v.y = 0; c.y += g - low; }
  if (low < g) c.y += g - low;
  const vh = Math.hypot(v.x, v.z);
  if (vh > 1e-6) {
    const k = Math.max(0, vh - SLIDE_MU * GRAVITY * h) / vh;
    v.x *= k; v.z *= k;
  }
  b.w.multiplyScalar(Math.max(0, 1 - h * 6));
  // el peso lo tumba: se va quedando plano contra el suelo
  lying(b, tmpQ2);
  b.q.slerp(tmpQ2, Math.min(1, h * 4));
  if (vh < 0.6 && Math.abs(v.y) < 0.5 && b.t > 0.2) {
    b.phase = 'down';
    b.t = 0;
    v.set(0, 0, 0);
    b.w.set(0, 0, 0);
  }
}

/** Empieza a levantarse girando sobre los pies, que se quedan donde estaban. */
function getUp(b: Body) {
  const u = axis(b, tmpU);
  b.c.addScaledVector(u, -COM * b.h); // de aquí en adelante `c` son los pies
  b.c.y = surfaceAt(b.c.x, b.c.z, b.c.y + 0.6);
  b.q0.copy(b.q);
  b.q1.setFromUnitVectors(u, UP).multiply(b.q);
  b.phase = 'up';
  b.t = 0;
}

/** Hacia dónde mira el cuerpo en planta (para cuando vuelve a andar). */
export function headingOf(b: Body) {
  tmpV.set(0, 0, 1).applyQuaternion(b.q);
  return Math.atan2(tmpV.x, tmpV.z);
}

/**
 * Posición de los pies (el origen del modelo) para dibujar el cuerpo. En el aire y tendido el modelo gira
 * alrededor del centro de masas; al levantarse, alrededor de los pies.
 */
export function modelOrigin(b: Body, out: THREE.Vector3) {
  if (b.phase === 'up' || b.phase === 'done') return out.copy(b.c);
  return out.copy(b.c).addScaledVector(axis(b, tmpU), -COM * b.h);
}

/** Animación de brazos y piernas: [fase, amplitud del balanceo, apertura]. */
export function limbPose(b: Body): [number, number, number] {
  if (b.phase === 'air') return [b.flail % (Math.PI * 2), 0.9, 1];
  if (b.phase === 'down') return [b.flail % (Math.PI * 2), 0.9 * Math.max(0, 1 - b.t * 3), 0.45];
  const k = Math.min(1, b.t / UP_TIME);
  return [0, 0, 0.45 * (1 - k)];
}
