/** Reglas de la partida: dinero, búsqueda policial y ranas doradas. Sin gráficos, para poder probarlas. */

export const MAX_STARS = 5;
const COOL = 14; // segundos sin que te vean para perder la primera estrella
const NEXT = 7; // y cada una de las siguientes
const ARREST = 2.6; // segundos parado con un policía al lado

/** Nivel de búsqueda: sube con los delitos y baja si te pierden de vista. */
export class Wanted {
  private heat = 0;
  private hidden = 0;
  private held = 0;

  get stars() { return Math.min(MAX_STARS, Math.floor(this.heat + 1e-9)); }
  /** 0..1: cuánto falta para que te detengan. */
  get arrest() { return Math.min(1, this.held / ARREST); }

  /** Suma un delito (1 = una estrella). Devuelve true si cambia el número de estrellas. */
  commit(amount: number) {
    const before = this.stars;
    this.heat = Math.min(MAX_STARS + 0.9, this.heat + amount);
    this.hidden = 0;
    return this.stars !== before;
  }

  clear() { this.heat = this.hidden = this.held = 0; }

  /** `seen`: algún policía te ve. `cornered`: tienes uno al lado y estás parado. Devuelve true si te detienen. */
  update(dt: number, seen: boolean, cornered: boolean) {
    if (this.stars === 0) {
      this.heat = Math.max(0, this.heat - dt / 60); // los delitos menores se olvidan
      this.held = 0;
      return false;
    }
    this.hidden = seen ? 0 : this.hidden + dt;
    if (this.hidden > COOL) {
      this.heat = this.stars - 1;
      this.hidden = COOL - NEXT;
    }
    this.held = cornered ? this.held + dt : Math.max(0, this.held - dt * 2);
    if (this.held < ARREST) return false;
    this.clear();
    return true;
  }
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'salmantica.partida';

/** Dinero y ranas encontradas; se guardan en este navegador. */
export class Progress {
  money = 0;
  /** Mejor combo, en puntos. */
  best = 0;
  readonly frogs = new Set<string>();

  constructor(private readonly store?: Store) {
    try {
      const d: unknown = JSON.parse(store?.getItem(KEY) ?? 'null');
      if (!d || typeof d !== 'object') return;
      const { money, frogs, best } = d as { money?: unknown; frogs?: unknown; best?: unknown };
      if (typeof best === 'number' && Number.isFinite(best)) this.best = Math.max(0, Math.min(1e9, Math.floor(best)));
      if (typeof money === 'number' && Number.isFinite(money)) this.money = Math.max(0, Math.min(1e9, Math.floor(money)));
      if (Array.isArray(frogs)) for (const f of frogs) if (typeof f === 'string') this.frogs.add(f);
    } catch { /* datos estropeados: se empieza de cero */ }
  }

  private save() {
    try { this.store?.setItem(KEY, JSON.stringify({ money: this.money, best: this.best, frogs: [...this.frogs] })); } catch { /* sin sitio o sin permiso */ }
  }
  earn(n: number) { this.money += Math.round(n); this.save(); }
  /** Paga si le llega. */
  pay(n: number) {
    if (this.money < n) return false;
    this.money -= n;
    this.save();
    return true;
  }
  /** Multa: lo que haya, hasta `n`. */
  fine(n: number) { const f = Math.min(this.money, n); this.money -= f; this.save(); return f; }
  /** true si el combo es el mejor hasta ahora. */
  record(points: number) {
    if (points <= this.best) return false;
    this.best = Math.round(points);
    this.save();
    return true;
  }
  /** true si es la primera vez que se encuentra. */
  findFrog(id: string) {
    if (this.frogs.has(id)) return false;
    this.frogs.add(id);
    this.save();
    return true;
  }
}

/** Lo que paga una misión según la medalla. */
export const REWARD = { oro: 600, plata: 400, bronce: 250, ninguna: 150 } as const;
export const euros = (n: number) => `${Math.round(n).toLocaleString('es-ES', { useGrouping: true })} €`;
