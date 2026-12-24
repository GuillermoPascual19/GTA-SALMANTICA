/**
 * Combos: encadenar piruetas (en monopatín) o maniobras (en coche) sin caerse ni chocar. Cada una suma puntos y sube el
 * multiplicador; repetir la misma vale cada vez menos. Sin gráficos, para poder probarlo.
 */

/** Segundos que se aguanta sin hacer nada antes de que el combo se cobre. */
export const LINK = 1.8;
/** Puntos que valen un euro. */
export const POINTS_PER_EURO = 60;
const MAX_MULT = 12;

export interface Line { name: string; points: number; times: number }

export class Combo {
  /** Lo encadenado, en orden de aparición; las repeticiones se cuentan en su entrada. */
  readonly lines: Line[] = [];
  private count = 0;
  private idle = 0;

  get active() { return this.lines.length > 0; }
  get base() { return Math.round(this.lines.reduce((a, l) => a + l.points, 0)); }
  get mult() { return Math.min(MAX_MULT, this.count); }
  get total() { return this.base * this.mult; }
  /** 1 recién encadenado … 0 a punto de cobrarse. */
  get left() { return this.active ? Math.max(0, 1 - this.idle / LINK) : 0; }

  /** Suma una pirueta. La segunda vez que se repite vale 2/3; la tercera, 1/2; la cuarta, 2/5… */
  add(name: string, points: number) {
    const old = this.lines.find((l) => l.name === name), worth = points * (2 / (2 + (old?.times ?? 0)));
    if (old) { old.points += worth; old.times++; } else this.lines.push({ name, points: worth, times: 1 });
    this.count++;
    this.idle = 0;
  }

  /** Alarga la última maniobra de ese nombre (deslizarse, equilibrio, derrape) sin subir el multiplicador. */
  extend(name: string, points: number) {
    const l = this.lines.find((q) => q.name === name);
    if (l) { l.points += points / l.times; this.idle = 0; } else this.add(name, points);
  }

  /** `busy`: sigue en ello (en el aire, deslizándose…), así que no corre el tiempo. Devuelve los puntos al cobrarse. */
  update(dt: number, busy: boolean): number {
    if (!this.active) return 0;
    this.idle = busy ? 0 : this.idle + dt;
    if (this.idle < LINK) return 0;
    const won = this.total;
    this.drop();
    return won;
  }

  /** Caída o choque: se pierde. Devuelve lo que había. */
  drop() {
    const lost = this.total;
    this.lines.length = this.count = this.idle = 0;
    return lost;
  }
}

/** Lo que se dice al cobrar un combo, según su tamaño. */
export const praise = (points: number) =>
  points >= 12000 ? '¡De otro planeta!' : points >= 6000 ? '¡Qué barbaridad!' : points >= 2500 ? '¡Menudo crack!' : points >= 1000 ? '¡Muy bien!' : 'Bien';

/** Lo que el conductor necesita contar en cada fotograma para puntuar. */
export interface DriveState { speed: number; skid: number; air: boolean; crash: number; gap: number }

/** Maniobras al volante: derrapes, saltos y pasar rozando a otros coches. */
export class Stunts {
  private slide = 0;
  private flight = 0;
  private near = false;

  constructor(private readonly combo: Combo) {}

  /** `gap`: metros libres hasta el vehículo más cercano. Devuelve los puntos perdidos si ha chocado. */
  update(dt: number, s: DriveState): number {
    const v = Math.abs(s.speed);
    if (s.crash > 3.5) { this.reset(); return this.combo.drop(); }
    // derrape: cuenta a partir de medio segundo seguido
    if (s.skid > 0.45 && v > 7 && !s.air) {
      const before = this.slide;
      this.slide += dt;
      if (before < 0.5 && this.slide >= 0.5) this.combo.add('Derrape', 80);
      else if (this.slide > 0.5) this.combo.extend('Derrape', dt * v * 9);
    } else if (s.skid < 0.25) this.slide = 0;
    if (s.air) this.flight += dt;
    else {
      if (this.flight > 0.45) this.combo.add('Salto', 200 + this.flight * 400);
      this.flight = 0;
    }
    // rozar: se apunta al alejarse, cuando ya se sabe que no ha habido golpe
    if (v > 14 && s.gap < 0.7) this.near = true;
    else if (this.near && s.gap > 1.2) { this.near = false; if (v > 10) this.combo.add('Por los pelos', 120 + v * 6); }
    return 0;
  }

  reset() { this.slide = this.flight = 0; this.near = false; }
}
