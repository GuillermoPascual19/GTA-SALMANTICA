/**
 * Físicas propias y ligeras, hechas a la medida de este mundo:
 *  - el suelo es un campo de alturas (relieve del IGN) más los tableros de los puentes;
 *  - las paredes son segmentos verticales (fachadas, con altura infinita) y pretiles (con franja de altura);
 *  - personaje, coche, tráfico y peatones se aproximan por círculos en planta más una altura.
 *
 * No se usa un motor genérico (Rapier, cannon-es, Ammo): pesarían cientos de KB o MB (WASM) para resolver un
 * problema que aquí es 2,5D, y tendríamos que convertir miles de fachadas en cuerpos rígidos. Esto cabe en
 * unos pocos KB, no reserva memoria por frame y se puede probar sin navegador.
 */

/** Gravedad real, para el coche. */
export const GRAVITY = 9.81;

/** Segmento de pared. Sin `y0`/`y1` es una fachada (choca a cualquier altura). */
export interface Wall {
  ax: number; az: number; bx: number; bz: number;
  y0?: number; y1?: number;
}

/** Punto mutable en planta (THREE.Vector3 cumple esta forma). */
export interface XZ { x: number; z: number }

/** Resultado de la última colisión: hacia dónde se empujó (normal media) y cuánto. */
export interface Contact { nx: number; nz: number; depth: number }

const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** Rejilla de paredes para resolver colisiones círculo-segmento rápidamente. */
export class Collider {
  private grid = new Map<number, Wall[]>();
  private readonly cell = 16;
  /** Normal y profundidad acumuladas de la última llamada a `resolve`. */
  readonly contact: Contact = { nx: 0, nz: 0, depth: 0 };

  constructor(walls: readonly Wall[]) {
    for (const s of walls) {
      const x0 = Math.floor(Math.min(s.ax, s.bx) / this.cell), x1 = Math.floor(Math.max(s.ax, s.bx) / this.cell);
      const z0 = Math.floor(Math.min(s.az, s.bz) / this.cell), z1 = Math.floor(Math.max(s.az, s.bz) / this.cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const k = key(x, z);
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(s);
      }
    }
  }

  /**
   * Empuja el círculo (p, r) fuera de las paredes cercanas. `y0`..`y1` es la franja de altura que ocupa:
   * los pretiles solo chocan con quien está a su altura. Devuelve true si hubo contacto y deja en `contact`
   * la dirección total del empuje.
   */
  resolve(p: XZ, r: number, y0 = -Infinity, y1 = Infinity): boolean {
    const c = this.contact;
    const sx = p.x, sz = p.z;
    const cx = Math.floor(p.x / this.cell), cz = Math.floor(p.z / this.cell);
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const list = this.grid.get(key(cx + i, cz + j));
        if (!list) continue;
        for (const s of list) {
          if (s.y0 !== undefined && (y1 < s.y0 || y0 > (s.y1 ?? Infinity))) continue;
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
    const ex = p.x - sx, ez = p.z - sz;
    c.depth = Math.hypot(ex, ez);
    c.nx = c.depth > 1e-9 ? ex / c.depth : 0;
    c.nz = c.depth > 1e-9 ? ez / c.depth : 0;
    return c.depth > 1e-9;
  }
}

/**
 * Separa el punto `p` de un círculo de radio `r` centrado en `o`. Devuelve la profundidad (0 si no se tocan)
 * y deja la normal (de `o` hacia `p`) en `out`.
 */
export function pushOut(p: XZ, o: XZ, r: number, out?: Contact): number {
  const dx = p.x - o.x, dz = p.z - o.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r || d2 < 1e-6) return 0;
  const d = Math.sqrt(d2);
  p.x = o.x + (dx / d) * r;
  p.z = o.z + (dz / d) * r;
  if (out) { out.nx = dx / d; out.nz = dz / d; out.depth = r - d; }
  return r - d;
}

/**
 * Trocea `dt` en pasos de como mucho `max` segundos. A paso fijo pequeño, un coche a 160 km/h avanza menos que
 * su radio de colisión y no atraviesa paredes, y el resultado no depende de los FPS del equipo.
 */
export function substeps(dt: number, max = 1 / 90): { n: number; h: number } {
  const n = Math.max(1, Math.min(8, Math.ceil(dt / max - 1e-9)));
  return { n, h: dt / n };
}

/** Ángulo en (-π, π]. */
export function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Muelle amortiguado (para la suspensión y la cámara): integra x hacia `target`. */
export class Spring {
  x = 0;
  v = 0;
  constructor(private readonly k: number, private readonly zeta: number) {}
  step(target: number, dt: number) {
    const c = 2 * this.zeta * Math.sqrt(this.k);
    this.v += (-(this.x - target) * this.k - this.v * c) * dt;
    this.x += this.v * dt;
    return this.x;
  }
  /** Golpe (p. ej. al aterrizar): cambia la velocidad del muelle. */
  kick(dv: number) { this.v += dv; }
  reset() { this.x = this.v = 0; }
}
