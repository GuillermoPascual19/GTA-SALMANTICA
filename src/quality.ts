import type * as THREE from 'three';

/** Lo que se dibuja según lo que aguante el equipo. Las distancias, en metros. */
export interface Quality {
  /** Nombre en el menú. */
  name: string;
  /** Píxeles por punto de la pantalla, como mucho, y bordes suavizados. */
  dpr: number;
  antialias: boolean;
  /** Personas y coches en marcha, como mucho, y parte de las plazas de aparcamiento ocupadas. */
  people: number;
  cars: number;
  parked: number;
  /** Lado de la imagen de las sombras, y cada cuántos fotogramas se rehace. */
  shadow: number;
  shadowEvery: number;
  /** Hasta dónde se ve el relieve menudo de las fachadas, y hasta dónde se ve la ciudad a pie. */
  detail: number;
  view: number;
  /** A partir de aquí, lo que no se ve suelta la memoria de la gráfica. */
  keep: number;
}

export const QUALITY = {
  movil: { name: 'Móvil', dpr: 1.1, antialias: false, people: 110, cars: 50, parked: 0.4, shadow: 1024, shadowEvery: 2, detail: 70, view: 700, keep: 520 },
  baja: { name: 'Baja', dpr: 1.25, antialias: false, people: 220, cars: 90, parked: 0.45, shadow: 1024, shadowEvery: 2, detail: 100, view: 900, keep: 900 },
  media: { name: 'Media', dpr: 1.5, antialias: true, people: 450, cars: 180, parked: 0.72, shadow: 2048, shadowEvery: 1, detail: 160, view: 1200, keep: Infinity },
  alta: { name: 'Alta', dpr: 1.5, antialias: true, people: 650, cars: 220, parked: 0.8, shadow: 3072, shadowEvery: 1, detail: 220, view: 1500, keep: Infinity },
  cine: { name: 'Cine', dpr: 2, antialias: true, people: 900, cars: 260, parked: 0.85, shadow: 4096, shadowEvery: 1, detail: 320, view: 2000, keep: Infinity },
} as const satisfies Record<string, Quality>;
export type QualityKey = keyof typeof QUALITY;
const isQuality = (k: string | null | undefined): k is QualityKey => !!k && Object.hasOwn(QUALITY, k);

const SAVED = 'salmantica.calidad';
/** El nivel de `?calidad=`, el que se eligió en el menú o el que parece adecuado para el equipo. `auto`: no lo ha elegido nadie. */
export function pickQuality(search: string, store: Pick<Storage, 'getItem'> | undefined, device: { touch: boolean; cores: number }): { key: QualityKey; auto: boolean } {
  const asked = new URLSearchParams(search).get('calidad'), saved = store?.getItem(SAVED);
  for (const k of [asked, saved]) if (isQuality(k)) return { key: k, auto: false };
  return { key: device.touch ? 'movil' : device.cores <= 4 ? 'baja' : 'media', auto: true };
}
/** Guarda lo elegido en el menú; `auto` vuelve a lo que decida el juego. */
export function saveQuality(store: Storage | undefined, key: string) {
  if (isQuality(key)) store?.setItem(SAVED, key);
  else store?.removeItem(SAVED);
}

/**
 * Resolución adaptativa: si los FPS bajan de `low`, renderiza a menos píxeles (hasta `min` de la
 * resolución de partida); si sobra margen por encima de `high`, la va recuperando. Es lo que más
 * ayuda en portátiles con gráfica integrada, donde el coste lo marcan los píxeles (sombras,
 * niebla, antialiasing) más que la CPU. Mide medias de 1,5 s para no oscilar.
 */
export class AdaptiveResolution {
  scale = 1;
  /**
   * Recortes además de la resolución, de 0 (ninguno) a 2: sombras un fotograma sí y otro no, y relieve y niebla más cerca. El
   * primero apenas se nota y va antes que bajar la resolución; el segundo, solo si con la resolución mínima no basta.
   */
  strain: 0 | 1 | 2 = 0;
  private short = 0;
  private spare = 0;
  private acc = 0;
  private frames = 0;
  private cooldown = 2; // s: no se toca nada mientras arranca

  constructor(
    private renderer: THREE.WebGLRenderer,
    private base: number,
    fixed: number | null = null,
    private opts = { low: 48, high: 57, min: 0.55, step: 0.12 },
  ) {
    this.fixed = fixed !== null;
    if (fixed !== null) this.scale = Math.min(1, Math.max(0.25, fixed));
    renderer.setPixelRatio(base * this.scale);
  }

  private fixed: boolean;

  private last = performance.now();

  /** En vez de `update` cuando el fotograma lleva trabajo de más y no cuenta. */
  rest() { this.last = performance.now(); this.acc = this.frames = 0; }

  /** Se llama una vez por frame. Usa el reloj real: el dt del juego va recortado a 50 ms. */
  update() {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    if (this.fixed) return;
    // pestaña en segundo plano o tirón suelto: no dice nada de lo que aguanta el equipo
    if (dt > 1) { this.acc = this.frames = 0; return; }
    if (this.cooldown > 0) { this.cooldown -= dt; return; }
    this.acc += dt;
    this.frames++;
    if (this.acc < 1.5) return;
    const fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;
    const { low, high, min, step } = this.opts;
    // ya a la resolución mínima y sigue sin llegar: el problema no son los píxeles
    this.short = fps < low * 0.85 && this.scale <= min + 1e-6 ? this.short + 1 : 0;
    this.spare = fps > high && this.scale >= 1 - 1e-6 ? this.spare + 1 : 0;
    if (this.short >= 3 && this.strain < 2) { this.strain++; this.short = 0; }
    if (this.spare >= 12 && this.strain > 0) { this.strain--; this.spare = 0; }
    let next = this.scale;
    if (fps < low && !this.strain) { this.strain = 1; this.cooldown = 0.5; return; }
    if (fps < low) next = Math.max(min, this.scale - step * (fps < low * 0.6 ? 2 : 1));
    else if (fps > high) next = Math.min(1, this.scale + step / 2);
    if (next === this.scale) return;
    this.scale = next;
    this.renderer.setPixelRatio(this.base * next);
    this.cooldown = 0.5;
  }
}

/** Marcador de FPS (se activa con ?fps en la dirección). */
export class FpsMeter {
  private el: HTMLDivElement;
  private acc = 0;
  private frames = 0;
  private load = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'fps-meter';
    parent.appendChild(this.el);
  }

  /** Añade al marcador lo que tardó la carga. */
  note(load: string) { this.el.textContent = this.load = ` · carga ${load}`; }

  update(dt: number, renderer: THREE.WebGLRenderer, scale: number) {
    this.acc += dt;
    this.frames++;
    if (this.acc < 0.5) return;
    const info = renderer.info.render;
    const px = renderer.getPixelRatio();
    // textContent: nunca se interpreta como HTML
    this.el.textContent =
      `${Math.round(this.frames / this.acc)} FPS · resolución ${Math.round(scale * 100)} % (×${px.toFixed(2)})` +
      ` · ${info.calls} llamadas · ${Math.round(info.triangles / 1000)} k triángulos${this.load}`;
    this.acc = 0;
    this.frames = 0;
  }
}
