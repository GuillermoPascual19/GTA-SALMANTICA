/** Coches a los que se golpea: salen despedidos, patinan, chocan entre sí y contra las fachadas, y se paran. */
import { GRAVITY, nearestOnSpine, pushOut, wrapAngle, type Collider, type Contact, type Obstacle, type XZ } from './physics';

export interface Loose {
  x: number; z: number; yaw: number;
  vx: number; vz: number; w: number;
  half: number; wide: number; mass: number;
  /** Segundos que lleva quieto. */
  rest: number;
}

/** Masa relativa a un utilitario, por volumen. */
export const massOf = (c: { L: number; W: number; H: number }) => (c.L * c.W * c.H) / 10.5;
/** Momento de inercia por unidad de masa de una caja. */
export const inertiaOf = (half: number, wide: number) => (half * half + wide * wide) / 3;

const SLIDE = 0.8 * GRAVITY; // m/s²: goma arrastrada de lado
const ROLL = 0.4 * GRAVITY; // m/s²: a lo largo rueda con el freno puesto
const hit: Contact = { nx: 0, nz: 0, depth: 0 };

/** Aplica un impulso (jx, jz) en el punto (x, z): cambia la velocidad y hace girar el coche. */
export function strike(b: Loose, jx: number, jz: number, x: number, z: number) {
  b.vx += jx / b.mass;
  b.vz += jz / b.mass;
  const spin = ((z - b.z) * jx - (x - b.x) * jz) / (b.mass * inertiaOf(b.half, b.wide));
  b.w = Math.max(-2.6, Math.min(2.6, b.w + spin * 0.5));
  b.rest = 0;
}

/** Avanza un coche suelto. `others`: vehículos cercanos, a los que pasa parte del golpe. */
export function slide(b: Loose, dt: number, collider: Collider | null, others: readonly Obstacle[]) {
  const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
  let vf = b.vx * fx + b.vz * fz, vl = b.vx * fz - b.vz * fx;
  vf -= Math.sign(vf) * Math.min(Math.abs(vf), ROLL * dt);
  vl -= Math.sign(vl) * Math.min(Math.abs(vl), SLIDE * dt);
  b.vx = fx * vf + fz * vl;
  b.vz = fz * vf - fx * vl;
  b.w -= Math.sign(b.w) * Math.min(Math.abs(b.w), 3.2 * dt);
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.yaw = wrapAngle(b.yaw + b.w * dt);

  const r = b.wide + 0.05;
  for (const k of [b.half - r, r - b.half]) {
    const ox = b.x + Math.sin(b.yaw) * k, oz = b.z + Math.cos(b.yaw) * k, p: XZ = { x: ox, z: oz };
    if (collider?.resolve(p, r, -Infinity, Infinity, true)) bounce(b, p, ox, oz, collider.contact.nx, collider.contact.nz, null);
    for (const o of others) {
      const s = nearestOnSpine(p, o), px = p.x, pz = p.z;
      if (pushOut(p, s, s.r + r, hit) > 0) bounce(b, p, px, pz, hit.nx, hit.nz, o);
    }
  }
  b.rest = Math.hypot(b.vx, b.vz) < 0.25 && Math.abs(b.w) < 0.15 ? b.rest + dt : 0;
}

function bounce(b: Loose, p: XZ, ox: number, oz: number, nx: number, nz: number, o: Obstacle | null) {
  b.x += p.x - ox;
  b.z += p.z - oz;
  const ovx = o ? o.vx ?? Math.sin(o.yaw) * o.v : 0, ovz = o ? o.vz ?? Math.cos(o.yaw) * o.v : 0;
  const vn = (b.vx - ovx) * nx + (b.vz - ovz) * nz;
  if (vn >= 0) return;
  const m2 = o?.push ? o.mass ?? 1 : Infinity, j = (-1.1 * vn * b.mass) / (1 + b.mass / m2);
  const rest = b.rest;
  strike(b, nx * j, nz * j, p.x - nx * b.wide, p.z - nz * b.wide);
  if (vn > -0.5) b.rest = rest; // apoyarse en algo no es un golpe
  o?.push?.(-nx * j, -nz * j, p.x - nx * b.wide, p.z - nz * b.wide);
}
