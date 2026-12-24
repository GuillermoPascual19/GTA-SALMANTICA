/** Sonido procedural con WebAudio: motor, claxon, golpes, sirena, pasos y avisos. No se descarga nada. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private engine!: { a: OscillatorNode; b: OscillatorNode; gain: GainNode; lp: BiquadFilterNode };
  private siren!: { osc: OscillatorNode; gain: GainNode };
  private skid!: { gain: GainNode; f: BiquadFilterNode };
  private wind!: GainNode;
  private wheels!: { gain: GainNode; f: BiquadFilterNode };
  private scrape!: GainNode;
  private gear = 1;
  private rev = 0.3;
  private horn!: GainNode;
  private noise!: AudioBuffer;
  private step = 0;
  muted = false;

  constructor() {
    try { this.muted = localStorage.getItem('salmantica.silencio') === '1'; } catch { /* sin almacenamiento */ }
  }

  /** Los navegadores solo dejan sonar después de un gesto: se llama en la primera tecla o clic. */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    if (typeof AudioContext === 'undefined') return;
    const c = (this.ctx = new AudioContext());
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.5;
    this.out.connect(c.destination);
    const gain = (to: AudioNode, v = 0) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const osc = (type: OscillatorType, f: number, to: AudioNode) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); return o; };
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const eg = gain(this.out), lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 300;
    lp.connect(eg);
    this.engine = { a: osc('sawtooth', 40, lp), b: osc('square', 20, lp), gain: eg, lp };
    this.horn = gain(this.out);
    for (const f of [392, 494]) osc('sawtooth', f, gain(this.horn, 0.5));
    const sg = gain(this.out), so = osc('triangle', 700, sg), lfo = c.createOscillator(), depth = c.createGain();
    lfo.type = 'square'; lfo.frequency.value = 0.9; depth.gain.value = 130; // dos tonos, como las de aquí
    lfo.connect(depth).connect(so.frequency);
    lfo.start();
    this.siren = { osc: so, gain: sg };
    const kg = gain(this.out);
    this.skid = { gain: kg, f: this.loop(1500, 7, kg) };
    const wg = gain(this.out);
    this.wheels = { gain: wg, f: this.loop(700, 1.2, wg) };
    this.scrape = gain(this.out);
    this.loop(3100, 5, this.scrape);
    this.wind = gain(this.out);
    this.loop(520, 0.5, this.wind);
    this.loop(260, 0.4, gain(this.out, 0.035)); // rumor de ciudad
  }

  private loop(freq: number, q: number, to: AudioNode) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = this.noise; s.loop = true;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    s.connect(f).connect(to);
    s.start();
    return f;
  }

  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem('salmantica.silencio', this.muted ? '1' : '0'); } catch { /* sin almacenamiento */ }
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Ruido corto filtrado: golpes y pasos. */
  private burst(freq: number, vol: number, len: number) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + len);
    s.connect(f).connect(g).connect(this.out);
    s.start(c.currentTime, Math.random() * 0.5, len);
  }
  private tone(freq: number, at: number, len: number, vol = 0.18) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + len);
  }

  crash(force: number) { this.burst(500 + force * 120, Math.min(0.9, 0.15 + force * 0.06), 0.25 + Math.min(0.4, force * 0.03)); }
  /** Farola al suelo: chapa. */
  clank() { this.burst(2600, 0.35, 0.18); this.tone(310, 0, 0.35, 0.2); this.tone(467, 0.02, 0.25, 0.12); }
  coin() { this.tone(988, 0, 0.12); this.tone(1319, 0.09, 0.3); }
  prize() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.11, 0.35)); }
  busted() { [330, 277, 220].forEach((f, i) => this.tone(f, i * 0.2, 0.45)); }

  /** La cola de la tabla contra el suelo, y las ruedas al caer. */
  pop() { this.burst(2400, 0.4, 0.07); this.tone(190, 0, 0.09, 0.2); }
  touchdown(fall: number) { this.burst(1300, Math.min(0.5, 0.12 + fall * 0.05), 0.11); }
  /** Bandada que echa a volar: aleteos seguidos. */
  flutter() { for (let i = 0; i < 9; i++) setTimeout(() => this.burst(1500, 0.13 - i * 0.012, 0.06), i * 62); }
  /** Ruedas del monopatín (m/s; 0 si no ruedan) y roce contra un borde. */
  board(speed: number, grinding: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.abs(speed);
    this.wheels.gain.gain.setTargetAtTime(Math.min(0.3, v * 0.03), t, 0.04);
    this.wheels.f.frequency.setTargetAtTime(380 + v * 75, t, 0.06);
    this.scrape.gain.setTargetAtTime(grinding ? 0.4 : 0, t, 0.02);
  }

  /** Una vez por fotograma. */
  update(dt: number, s: { driving: boolean; speed: number; throttle: number; skid: number; air: boolean; horn: boolean; walk: number; siren: number; big: boolean }) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, v = Math.abs(s.speed), set = (p: AudioParam, x: number, k = 0.06) => p.setTargetAtTime(x, t, k);
    // caja de cambios aparente: las revoluciones caen en cada marcha, y no se reduce hasta bajar un poco más
    const gears = [0, 8, 15, 23, 32, 60], up = gears[this.gear], down = gears[this.gear - 1];
    if (v > up && this.gear < 5) this.gear++; else if (v < down - 1.5 && this.gear > 1) this.gear--;
    const lo = gears[this.gear - 1], want = s.air || (v < 5 && s.skid > 0.3 && s.throttle > 0) ? 1 : 0.28 + 0.72 * Math.min(1, Math.max(0, (v - lo * 0.45) / (gears[this.gear] - lo * 0.45)));
    this.rev += (want - this.rev) * Math.min(1, dt * 9);
    const rev = this.rev;
    const hz = (s.big ? 26 : 38) + rev * (s.big ? 55 : 105) * (0.75 + 0.25 * Math.abs(s.throttle));
    set(this.engine.a.frequency, hz);
    set(this.engine.b.frequency, hz / 2);
    set(this.engine.lp.frequency, 180 + rev * 700 + Math.abs(s.throttle) * 500);
    set(this.engine.gain.gain, s.driving ? 0.09 + Math.abs(s.throttle) * 0.08 : 0);
    set(this.skid.gain.gain, s.driving && s.skid > 0.2 ? Math.min(0.75, s.skid * 0.75) : 0, 0.04);
    set(this.skid.f.frequency, 950 + Math.min(1, v / 25) * 750 + s.skid * 200);
    set(this.wind.gain, s.driving ? Math.min(0.16, (v / 36) ** 2 * 0.16) : 0, 0.2);
    set(this.horn.gain, s.driving && s.horn ? 0.22 : 0, 0.01);
    set(this.siren.gain.gain, s.siren * 0.13, 0.15);
    // pasos
    this.step += s.driving ? 0 : dt * (s.walk > 3.5 ? 2.9 : s.walk > 0.3 ? 1.9 : 0);
    if (this.step >= 1) { this.step -= 1; this.burst(900, s.walk > 3.5 ? 0.12 : 0.06, 0.07); }
  }
}
