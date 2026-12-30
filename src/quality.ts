import type * as THREE from 'three';

/**
 * Resolución adaptativa: si los FPS bajan de `low`, renderiza a menos píxeles (hasta `min` de la
 * resolución de partida); si sobra margen por encima de `high`, la va recuperando. Es lo que más
 * ayuda en portátiles con gráfica integrada, donde el coste lo marcan los píxeles (sombras,
 * niebla, antialiasing) más que la CPU. Mide medias de 1,5 s para no oscilar.
 */
export class AdaptiveResolution {
  scale = 1;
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
    let next = this.scale;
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
