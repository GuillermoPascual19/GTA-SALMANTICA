/** Reloj de la carga: cuánto tarda cada fase desde que se abre la página. Se ve con `?fps` y con `?debug`. */
export class LoadClock {
  private last = 0;
  private readonly phases: [string, number][] = [];
  constructor(private readonly now = () => performance.now()) {}

  /** Acaba de terminar la fase `name`. */
  mark(name: string) {
    const t = this.now();
    this.phases.push([name, t - this.last]);
    this.last = t;
  }

  summary() {
    const s = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',');
    return `${s(this.last)} s (${this.phases.map(([n, ms]) => `${n} ${s(ms)}`).join(' · ')})`;
  }
}
