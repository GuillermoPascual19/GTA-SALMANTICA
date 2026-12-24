/**
 * Teclado, ratón y táctil. Traduce los eventos del navegador a «hacia dónde quiere ir el jugador» y a giros de
 * cámara; no sabe nada del juego, así que se prueba sin navegador.
 */
export interface InputHandlers {
  /** Pulsación nueva de una tecla (sin repeticiones ni atajos del navegador). */
  onKey(code: string): void;
  /** Giro de cámara en radianes. */
  onLook(dYaw: number, dPitch: number): void;
  /** Rueda: -1 acerca, 1 aleja. */
  onZoom(dir: number): void;
  /** Si el ratón y el dedo mueven al jugador y su cámara (en la vista aérea los usa el mapa). */
  onFoot(): boolean;
}

/** Píxeles que hay que arrastrar el dedo para ir a tope. */
const STICK_PX = 50;

/** Ctrl+F, Cmd+M…: es un atajo del navegador, no una tecla del juego. */
export const isShortcut = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey;

/** Botones del mando (disposición estándar) que equivalen a una tecla: Y coche, X arreglar, Atrás vista aérea, cruceta arriba monopatín. */
const PAD_KEYS: Record<number, string> = { 3: 'KeyF', 2: 'KeyR', 8: 'KeyV', 12: 'KeyT' };
const DEAD = 0.14;
/** Zona muerta y curva: cerca del centro el volante es fino. */
const curve = (v: number) => (Math.abs(v) < DEAD ? 0 : Math.sign(v) * ((Math.abs(v) - DEAD) / (1 - DEAD)) ** 1.5);

const unit = (v: number) => Math.max(-1, Math.min(1, v));

export class Input {
  private readonly keys = new Set<string>();
  private mouseDrag = false;
  // táctil: mitad izquierda mueve, mitad derecha gira la cámara
  private readonly stick = { id: -1, x0: 0, y0: 0, x: 0, z: 0 };
  private readonly swipe = { id: -1, x: 0, y: 0 };

  /** Mando: palanca izquierda, gatillos y botones, leídos en cada fotograma. */
  private readonly pad = { x: 0, z: 0, gas: 0, action: false, run: false, horn: false, back: false, flip: false, grab: false, grind: false, looking: false, down: new Set<number>() };

  constructor(private readonly win: Window, canvas: HTMLElement, private readonly on: InputHandlers) {
    win.addEventListener('keydown', (e) => this.keyDown(e));
    win.addEventListener('keyup', (e) => this.keys.delete(e.code));
    // sin foco no llegan los keyup ni los touchend: se suelta todo para que no siga andando solo
    win.addEventListener('blur', () => this.release());

    canvas.addEventListener('pointerdown', (e) => {
      if (!on.onFoot() || e.pointerType !== 'mouse') return;
      this.mouseDrag = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.mouseDrag) return;
      this.mouseDrag = false;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointercancel', () => { this.mouseDrag = false; });
    canvas.addEventListener('pointermove', (e) => {
      if (this.mouseDrag && on.onFoot()) on.onLook(-e.movementX * 0.005, e.movementY * 0.004);
    });
    canvas.addEventListener('wheel', (e) => { if (on.onFoot()) on.onZoom(Math.sign(e.deltaY)); }, { passive: true });

    canvas.addEventListener('touchstart', (e) => this.touchStart(e), { passive: true });
    canvas.addEventListener('touchmove', (e) => this.touchMove(e), { passive: true });
    // touchcancel: una llamada, un gesto del sistema… El dedo ya no está, aunque no haya touchend.
    for (const ev of ['touchend', 'touchcancel'] as const) canvas.addEventListener(ev, (e) => this.touchEnd(e), { passive: true });
  }

  /** Botón de pantalla que equivale a mantener pulsada una tecla. */
  bindButton(button: HTMLElement, code: string) {
    button.addEventListener('pointerdown', (e) => { e.preventDefault(); this.keys.add(code); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) button.addEventListener(ev, () => this.keys.delete(code));
  }

  /** Lee el mando, si hay uno conectado. Una vez por fotograma. */
  poll(dt: number, pads: readonly (Gamepad | null)[] = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []) {
    const g = pads.find((q) => q?.connected && q.mapping === 'standard'), p = this.pad;
    const on = (i: number) => g?.buttons[i]?.pressed ?? false, level = (i: number) => g?.buttons[i]?.value ?? 0;
    p.x = curve(g?.axes[0] ?? 0);
    p.z = curve(g?.axes[1] ?? 0);
    p.gas = level(7) - level(6);
    p.action = on(0) || on(5);
    p.run = on(1) || on(7);
    p.flip = on(2);
    p.grab = on(1);
    p.grind = on(4);
    p.horn = on(10);
    p.back = on(11);
    const lx = curve(g?.axes[2] ?? 0), ly = curve(g?.axes[3] ?? 0);
    p.looking = (lx !== 0 || ly !== 0) && this.on.onFoot();
    if (p.looking) this.on.onLook(-lx * 2.8 * dt, ly * 1.6 * dt);
    for (const [i, code] of Object.entries(PAD_KEYS)) {
      const b = Number(i);
      if (on(b) && !p.down.has(b)) { p.down.add(b); this.on.onKey(code); } else if (!on(b)) p.down.delete(b);
    }
  }

  /** Volante y pedales: teclado, dedo o gatillos del mando. */
  get drive() {
    const m = this.move;
    return { steer: unit(m.x), throttle: unit(this.pad.z - m.z + this.pad.gas) };
  }

  /** Dirección pedida: x hacia la derecha, z hacia atrás (sin acotar si se suman teclado y dedo). */
  get move() {
    return {
      x: this.held('KeyD', 'ArrowRight') - this.held('KeyA', 'ArrowLeft') + this.stick.x + this.pad.x,
      z: this.held('KeyS', 'ArrowDown') - this.held('KeyW', 'ArrowUp') + this.stick.z + this.pad.z,
    };
  }
  get run() { return this.pad.run || this.held('ShiftLeft', 'ShiftRight') === 1; }
  /** Espacio: saltar a pie, freno de mano en el coche. */
  get action() { return this.pad.action || this.held('Space') === 1; }
  /** En el monopatín. J: girar la tabla; K: agarrarla; L: deslizarse por un borde o ir sobre dos ruedas. */
  get tricks() {
    return { flip: this.pad.flip || this.held('KeyJ') === 1, grab: this.pad.grab || this.held('KeyK') === 1, grind: this.pad.grind || this.held('KeyL') === 1 };
  }
  /** H: claxon. */
  get horn() { return this.pad.horn || this.held('KeyH') === 1; }
  /** C: mirar atrás en el coche. */
  get back() { return this.pad.back || this.held('KeyC') === 1; }
  /** Está girando la cámara a mano. */
  get looking() { return this.mouseDrag || this.swipe.id >= 0 || this.pad.looking; }

  /** Suelta las teclas (al cambiar de modo). */
  clearKeys() { this.keys.clear(); }

  /** Suelta todo: teclas, ratón y dedos. */
  release() {
    this.clearKeys();
    this.mouseDrag = false;
    this.stick.id = this.swipe.id = -1;
    this.stick.x = this.stick.z = 0;
  }

  private held(...codes: string[]) { return codes.some((c) => this.keys.has(c)) ? 1 : 0; }

  private keyDown(e: KeyboardEvent) {
    if (isShortcut(e)) {
      // en macOS no llega el keyup de lo que se suelta con Cmd pulsado
      if (e.metaKey) this.clearKeys();
      return;
    }
    // no robar teclas a los botones y menús con foco
    if ((e.target as Element | null)?.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    this.keys.add(e.code);
    if (!e.repeat) this.on.onKey(e.code);
  }

  private touchStart(e: TouchEvent) {
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < this.win.innerWidth / 2 && this.stick.id < 0) {
        this.stick.id = t.identifier; this.stick.x0 = t.clientX; this.stick.y0 = t.clientY;
      } else if (this.swipe.id < 0) {
        this.swipe.id = t.identifier; this.swipe.x = t.clientX; this.swipe.y = t.clientY;
      }
    }
  }

  private touchMove(e: TouchEvent) {
    if (!this.on.onFoot()) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stick.id) {
        this.stick.x = unit((t.clientX - this.stick.x0) / STICK_PX);
        this.stick.z = unit((t.clientY - this.stick.y0) / STICK_PX);
      } else if (t.identifier === this.swipe.id) {
        this.on.onLook(-(t.clientX - this.swipe.x) * 0.006, (t.clientY - this.swipe.y) * 0.004);
        this.swipe.x = t.clientX; this.swipe.y = t.clientY;
      }
    }
  }

  private touchEnd(e: TouchEvent) {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stick.id) { this.stick.id = -1; this.stick.x = this.stick.z = 0; }
      if (t.identifier === this.swipe.id) this.swipe.id = -1;
    }
  }
}
