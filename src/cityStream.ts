import * as THREE from 'three';
import type { Body, Built, Order, Reply, Setup, Task } from './city.worker';
import { GROUND, type GroundLayer } from './city';
import type { Wall } from './physics';
import type { Block } from './sight';
import type { SkyMap } from './skylight';
import { tileKey } from './tiling';
import type { Bundle } from './wire';

/**
 * Construye la ciudad en otros hilos y la entrega por partes: primero el suelo, los monumentos sin zona y los edificios de
 * alrededor (con eso ya se juega) y después las demás zonas, empezando siempre por la más cercana a donde se esté.
 */
export interface Piece { bundle: Bundle; walls: Wall[]; blocks: Block[] }
/** `piece` se cumple cuando lo entregado ya se ve. */
interface Hooks { piece: (p: Piece) => Promise<void>; sky: (s: SkyMap) => void }

/** Capas del suelo repartidas en tandas que tardan parecido. */
const FLAT: readonly GroundLayer[][] = [['tierra', 'pavimento', 'verde'], ['plano', 'losa', 'damero', 'anaya', 'pasos', 'pretiles'], ['acera', 'bordillo', 'asfalto', 'adoquin']];
if (FLAT.flat().length !== GROUND.length) throw new Error('Hay capas del suelo sin hilo que las construya');

interface Entry { task: Task; /** Hace falta para empezar a jugar. */ first: boolean; tries: number }

export class CityStream {
  private readonly crew: Worker[] = [];
  private tasks: Entry[] = [];
  private zones: { at: [number, number]; tiles: Set<number>; done: boolean }[] = [];
  private pending = 0;
  private focus: [number, number] = [0, 0];
  private tile = 220;
  private hooks: Hooks | null = null;
  private opened!: () => void;
  private broke!: (e: Error) => void;
  /** Se cumple cuando se puede empezar a jugar; falla si los hilos no pueden construir lo imprescindible. */
  readonly playable = new Promise<void>((ok, no) => { this.opened = ok; this.broke = no; });
  /** Se cumple cuando no queda nada por construir ni por enseñar. */
  private finished!: () => void;
  readonly complete = new Promise<void>((ok) => { this.finished = ok; });

  /** Cuerpos de los peatones (ver `crowdBodies`), o nada si no los ha podido hacer. */
  private born!: (b?: THREE.BufferGeometry[]) => void;
  readonly bodies = new Promise<THREE.BufferGeometry[] | undefined>((ok) => { this.born = ok; });

  /** Arranca los hilos, para que vayan abriendo su código mientras se descargan los datos. Lanza un error si el navegador no puede. */
  constructor(size: number) {
    this.playable.catch(() => {}); // quien la espera llega más tarde
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./city.worker.ts', import.meta.url), { type: 'module' });
      w.onerror = (e) => this.fail(new Error(`No arranca un hilo de la ciudad: ${e.message}`));
      this.crew.push(w);
    }
    this.crew[0].addEventListener('message', (e: MessageEvent<Reply>) => { if ('people' in e.data) this.born(e.data.people.map(bodyOf)); });
    this.send(this.crew[0], { people: true });
  }

  /** Reparte los datos y empieza. */
  begin(setup: Setup, hooks: Hooks) {
    this.hooks = hooks;
    this.focus = setup.start;
    this.tile = setup.tile;
    for (const w of this.crew) {
      w.onmessage = (e: MessageEvent<Reply>) => this.ready(w, e.data);
      this.send(w, { setup });
    }
  }

  /** ¿Se ve ya la zona de (x, z)? */
  has(x: number, z: number) {
    const k = tileKey(x, z, this.tile);
    return this.zones.every((q) => q.done || !q.tiles.has(k));
  }
  /** Metros a la baldosa sin construir más cercana, o infinito si están todas. */
  get reach() {
    let min = Infinity;
    const [x, z] = this.focus, s = this.tile;
    for (const q of this.zones) if (!q.done) for (const k of q.tiles) {
      const x0 = (Math.floor(k / 65536) - 32768) * s, z0 = (k % 65536 - 32768) * s;
      min = Math.min(min, Math.hypot(Math.max(x0 - x, x - x0 - s, 0), Math.max(z0 - z, z - z0 - s, 0)));
    }
    return min;
  }
  /** Dónde está ahora el jugador: la siguiente zona será la más cercana. */
  near(x: number, z: number) { this.focus = [x, z]; }

  stop() {
    for (const w of this.crew) w.terminate();
    this.crew.length = this.tasks.length = 0;
  }

  private send(w: Worker, order: Order) { w.postMessage(order); }
  private fail(e: Error) { this.stop(); this.born(); this.broke(e); this.finished(); }

  private ready(w: Worker, r: Reply) {
    if ('failed' in r) return this.fail(new Error(r.failed));
    if (!('ready' in r)) return;
    if (!this.zones.length) {
      this.zones = r.ready.map((z) => ({ at: z.at, tiles: new Set(z.tiles), done: false }));
      const entry = (task: Task, first: boolean): Entry => ({ task, first, tries: 0 });
      // lo más largo primero, para que acaben todos a la vez
      this.tasks = [entry({ zone: 0 }, true), ...FLAT.map((ground) => entry({ ground }, true)), entry({ works: true }, true), entry({ sky: true }, true), ...this.zones.slice(1).map((_, i) => entry({ zone: i + 1 }, false))];
      if (!this.zones.length) { this.tasks.shift(); this.waiting--; }
      this.pending = this.tasks.length;
    }
    this.next(w);
  }

  private next(w: Worker) {
    const entry = this.tasks.find((t) => t.first) ?? this.tasks.reduce<Entry | undefined>((a, b) => (!a || this.away(b) < this.away(a) ? b : a), undefined);
    if (!entry) {
      // sin más trabajo devuelve su memoria; si otro falla, lo repite él mismo
      w.terminate();
      return;
    }
    this.tasks.splice(this.tasks.indexOf(entry), 1);
    w.onmessage = (e: MessageEvent<Reply>) => {
      this.receive(entry, e.data);
      if (this.crew.length) this.next(w);
    };
    this.send(w, { task: entry.task });
  }

  private away({ task }: Entry) {
    if (!('zone' in task)) return 0;
    const [x, z] = this.zones[task.zone].at;
    return Math.hypot(x - this.focus[0], z - this.focus[1]);
  }

  private receive(entry: Entry, r: Reply) {
    if ('failed' in r) {
      console.error('[salmantica] un hilo no ha podido construir su parte:', entry.task, r.failed);
      if (entry.first) return this.fail(new Error(r.failed));
      if (entry.tries++ < 1) { this.tasks.push(entry); return; }
    } else if ('sky' in r) this.hooks!.sky(r.sky);
    else if ('built' in r) this.hooks!.piece({ bundle: r.built.bundle, blocks: r.built.blocks, walls: wallsOf(r.built) }).then(() => this.shown(entry));
    if (!('built' in r)) this.shown(entry);
    if (entry.first) {
      this.waiting--;
      if (this.waiting === 0) this.opened();
    }
  }
  private shown({ task }: Entry) {
    if ('zone' in task) this.zones[task.zone].done = true;
    if (--this.pending) return;
    this.stop();
    this.finished();
  }

  /** Partes imprescindibles que faltan: la zona de salida, el suelo, lo que no es de ninguna zona y la luz. */
  private waiting = FLAT.length + 3;
}

function bodyOf({ attrs, index }: Body) {
  const g = new THREE.BufferGeometry();
  for (const a of attrs) g.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.itemSize));
  return g.setIndex(new THREE.BufferAttribute(index, 1));
}

/** Los muros viajan en una sola lista de números. */
function wallsOf({ walls: w }: Built) {
  const out: Wall[] = [];
  for (let i = 0; i < w.length; i += 7) {
    const q: Wall = { ax: w[i], az: w[i + 1], bx: w[i + 2], bz: w[i + 3] };
    if (!Number.isNaN(w[i + 4])) { q.y0 = w[i + 4]; q.y1 = w[i + 5]; }
    if (w[i + 6]) q.car = true;
    out.push(q);
  }
  return out;
}
