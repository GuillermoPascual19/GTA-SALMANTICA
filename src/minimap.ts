import type { City, Flat } from './types';
import { CAR_ROADS } from './roads';

export interface Blip { x: number; z: number; color: string; shape?: 'punto' | 'cuadro'; /** Se queda en el borde si está fuera. */ pin?: boolean }

/** Metros por lado del trozo de plano que se dibuja de una vez, y píxeles por metro. */
const TILE = 460, PX = 1.6, REDRAW = 70;
const VIEW = 105; // radio visible (m)

/** Minimapa redondo que gira con la cámara. El plano se dibuja en un lienzo aparte y solo se rehace al alejarse. */
export class Minimap {
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly base = document.createElement('canvas');
  private bx = Infinity;
  private bz = 0;

  constructor(private readonly city: City, private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
    this.base.width = this.base.height = TILE * PX;
  }

  private redraw(x: number, z: number) {
    const g = this.base.getContext('2d');
    if (!g) return;
    this.bx = x; this.bz = z;
    const half = TILE / 2, near = (p: Flat) => { for (let i = 0; i < p.length; i += 2) if (Math.abs(p[i] - x) < half + 40 && Math.abs(p[i + 1] - z) < half + 40) return true; return false; };
    const trace = (p: Flat, close: boolean) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, p[i], p[i + 1]); if (close) g.closePath(); };
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#4a4338';
    g.fillRect(0, 0, this.base.width, this.base.height);
    g.setTransform(PX, 0, 0, PX, (half - x) * PX, (half - z) * PX);
    g.lineCap = g.lineJoin = 'round';
    for (const [list, color] of [[this.city.green, '#5d6f3f'], [this.city.water ?? [], '#3f6f86'], [this.city.plazas, '#b9a680']] as const) {
      g.fillStyle = color;
      for (const a of list) if (near(a.r)) { trace(a.r, true); g.fill(); }
    }
    for (const cars of [false, true]) for (const r of this.city.roads) {
      if (r.tu || CAR_ROADS.has(r.k) !== cars || !near(r.p)) continue;
      g.strokeStyle = cars ? '#e9dfc9' : '#9c8c6c';
      g.lineWidth = Math.max(2.5, r.w);
      trace(r.p, false);
      g.stroke();
    }
    g.fillStyle = '#2b2620';
    for (const b of this.city.buildings) if (!b.part && near(b.r)) { trace(b.r, true); g.fill(); }
  }

  /** `yaw`: hacia dónde mira la cámara; `heading`: hacia dónde mira el jugador. */
  draw(x: number, z: number, yaw: number, heading: number, blips: readonly Blip[]) {
    const c = this.ctx;
    if (!c) return;
    if (Math.max(Math.abs(x - this.bx), Math.abs(z - this.bz)) > REDRAW) this.redraw(x, z);
    const n = this.canvas.width, r = n / 2, k = r / VIEW;
    // la cámara mira hacia (-sen, -cos): esa dirección queda hacia arriba
    const cs = Math.cos(yaw), sn = Math.sin(yaw), to = (px: number, pz: number): [number, number] => [((px - x) * cs - (pz - z) * sn) * k, ((px - x) * sn + (pz - z) * cs) * k];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, n, n);
    c.save();
    c.beginPath();
    c.arc(r, r, r - 3, 0, Math.PI * 2);
    c.clip();
    c.translate(r, r);
    c.save();
    c.rotate(yaw);
    c.scale(k, k);
    c.drawImage(this.base, this.bx - x - TILE / 2, this.bz - z - TILE / 2, TILE, TILE);
    c.restore();
    for (const b of blips) {
      let [px, pz] = to(b.x, b.z);
      const d = Math.hypot(px, pz), max = r - 13;
      if (d > max) { if (!b.pin) continue; px *= max / d; pz *= max / d; }
      c.fillStyle = b.color;
      c.strokeStyle = '#15120f';
      c.lineWidth = 2;
      c.beginPath();
      if (b.shape === 'cuadro') c.rect(px - 6, pz - 6, 12, 12); else c.arc(px, pz, 6.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    // el jugador, en el centro
    c.rotate(yaw - heading + Math.PI);
    c.fillStyle = '#f4ead8';
    c.strokeStyle = '#b5452b';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, -13); c.lineTo(9, 10); c.lineTo(0, 5); c.lineTo(-9, 10); c.closePath();
    c.stroke();
    c.fill();
    c.restore();
    const [nx, nz] = to(x, z - 1000), l = Math.hypot(nx, nz);
    c.fillStyle = '#e3a92f';
    c.font = '800 20px "Big Shoulders Display", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', r + (nx / l) * (r - 15), r + (nz / l) * (r - 15));
  }
}
