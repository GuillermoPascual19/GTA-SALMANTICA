import * as THREE from 'three';
import { Builder, quad } from './builder';
import type { Frame } from './frame';

/** Rótulos de fachada: todos los nombres en una sola textura, así cuestan una llamada de dibujo. */
const W = 2048, CW = 512, CH = 48, COLS = W / CW;
const PX_PER_M = 62;

export class Signs {
  private readonly names: { text: string; plaque: boolean; width: number }[] = [];
  readonly builder = new Builder();
  private readonly pending: { f: Frame; u: number; v: number; i: number }[] = [];
  constructor(private readonly max = 336) {}

  /** Pone el rótulo centrado en u, con la base a v metros. `plaque`: placa de bronce en vez de letrero. */
  add(f: Frame, u: number, v: number, name: string, plaque: boolean) {
    if (this.names.length >= this.max) return;
    this.names.push({ text: shorten(name), plaque, width: 0 });
    this.pending.push({ f, u, v, i: this.names.length - 1 });
  }

  /** Dibuja la textura y coloca los paneles. null si no hay rótulos (o no hay canvas). */
  build(): { map: THREE.Texture; geometry: THREE.BufferGeometry } | null {
    if (!this.names.length) return null;
    const rows = Math.ceil(this.names.length / COLS);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = THREE.MathUtils.ceilPowerOfTwo(rows * CH);
    const g = c.getContext('2d')!;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    this.names.forEach((n, i) => {
      const x = (i % COLS) * CW, y = Math.floor(i / COLS) * CH;
      let size = 30;
      const font = () => { g.font = n.plaque ? `600 ${size}px Georgia, serif` : `700 ${size}px "Helvetica Neue", Arial, sans-serif`; };
      font();
      while (g.measureText(n.text).width > CW - 28 && size > 14) { size--; font(); }
      n.width = Math.min(CW, Math.ceil(g.measureText(n.text).width) + 28);
      const x0 = x + (CW - n.width) / 2;
      const tones = ['#1f3a4d', '#4a2430', '#23422f', '#2d2f36', '#ece6d8'];
      const bg = n.plaque ? '#5a4a2c' : tones[(n.text.length * 7 + n.text.charCodeAt(0)) % tones.length];
      g.fillStyle = bg;
      g.fillRect(x0, y, n.width, CH);
      g.strokeStyle = n.plaque ? '#d9b96a' : 'rgba(255,255,255,0.35)';
      g.lineWidth = 2;
      g.strokeRect(x0 + 3, y + 3, n.width - 6, CH - 6);
      g.fillStyle = n.plaque ? '#f3dfa6' : bg === '#ece6d8' ? '#2b2b2b' : '#f6f1e4';
      g.fillText(n.text, x + CW / 2, y + CH / 2 + 1);
    });
    // visto desde la calle, u crece hacia la izquierda: el texto se coloca al revés
    for (const { f, u, v, i } of this.pending) {
      const n = this.names[i], w = Math.min(f.len * 0.95, n.width / PX_PER_M), h = (w * CH) / n.width;
      const x0 = (i % COLS) * CW + (CW - n.width) / 2, y0 = Math.floor(i / COLS) * CH;
      const a = x0 / W, b = (x0 + n.width) / W, t = 1 - y0 / c.height, d = 1 - (y0 + CH) / c.height;
      quad(this.builder, f.pt(u - w / 2, v, 0.3), f.pt(u + w / 2, v, 0.3), f.pt(u - w / 2, v + h, 0.3), f.pt(u + w / 2, v + h, 0.3), [f.nx, 0, f.nz], '#ffffff', [b, d, a, d, b, t, a, t]);
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return { map, geometry: this.builder.build() };
  }
}

/** Nombre corto para un rótulo: sin paréntesis, comillas ni segundas frases. */
export function shorten(name: string) {
  const s = name.replace(/\([^)]*\)/g, '').replace(/["«»“”]/g, '').split(/\. | - |\//)[0].replace(/\s+/g, ' ').trim();
  return s.length > 44 ? s.slice(0, 43).trimEnd() + '…' : s;
}
