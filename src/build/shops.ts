import * as THREE from 'three';
import { lit } from '../light';
import { SpatialGrid } from '../spatialGrid';
import { sheet } from '../textures';
import type { Local } from '../types';
import { Builder, hash, quad } from './builder';
import type { Frame } from './frame';
import { defaultRotulo, FONTS, parseRotulo, type Rotulo } from './rotulo';

/** Tramo de fachada en planta: por fuera, el edificio al que pertenece y si da a la calle `name`. */
export interface Stretch { f: Frame; u0: number; u1: number; owns: (x: number, z: number) => boolean; onStreet: (name: string) => boolean }

/** Un local ya situado en su fachada, en el metro `u`. */
export interface Placed { l: Local; u: number }

const REACH = 18; // m del punto de OSM a la fachada
const DEEP = 45; // m, si el punto es el centro de un edificio grande y la fachada es la de su calle

/** Reparte los locales entre las fachadas: la más cercana, mejor si es de su edificio y da a la calle de su dirección. */
export function assignLocales<T extends Stretch>(locales: readonly Local[], fronts: readonly T[]) {
  const grid = new SpatialGrid<T>(30), out = new Map<T, Placed[]>();
  for (const q of fronts) {
    const [ax, , az] = q.f.pt(q.u0, 0, 0), [bx, , bz] = q.f.pt(q.u1, 0, 0);
    grid.addSegment({ ax, az, bx, bz }, q, DEEP);
  }
  let lost = 0;
  for (const l of locales) {
    let best: T | null = null, cost = REACH, at = 0;
    for (const q of grid.near(l.x, l.z) ?? []) {
      const rx = l.x - q.f.ax, rz = l.z - q.f.az, u = rx * q.f.dx + rz * q.f.dz, d = rx * q.f.nx + rz * q.f.nz;
      const over = Math.max(0, q.u0 - u, u - q.u1);
      const far = Math.hypot(d, over);
      if (far >= DEEP || far * (REACH / DEEP) >= cost) continue;
      const own = q.owns(l.x, l.z), street = !!l.st && q.onStreet(l.st);
      let c = far;
      if (own && street) c *= REACH / DEEP;
      if (d < 0 && !own) c += 6; // el punto está dentro de otro edificio
      if (l.st && !street) c += 6;
      if (c < cost) { cost = c; best = q; at = Math.min(q.u1, Math.max(q.u0, u)); }
    }
    if (!best) { lost++; continue; }
    const list = out.get(best);
    if (list) list.push({ l, u: at });
    else out.set(best, [{ l, u: at }]);
  }
  return { byFront: out, lost };
}

/** Hueco del bajo con su local: de la vano `i0` al `i1` (incluidos); `at`, el que lleva la puerta. */
export interface Slot { p: Placed; at: number; i0: number; i1: number }

/**
 * Encaja los locales de una fachada en los vanos del bajo, respetando su orden. Los que no caben se quedan fuera.
 * `chars`: vanos de izquierda a derecha visto desde la calle, que es como decrece u.
 */
export function fitShops(placed: readonly Placed[], chars: string, uc: (i: number) => number): Slot[] {
  const n = chars.length, able = [...chars].map((c) => (/[cCs]/.test(c) ? 0 : /[vg.]/.test(c) ? 3 : 7));
  const list = [...placed].sort((a, b) => (a.l.k === 'oficina' ? 1 : 0) - (b.l.k === 'oficina' ? 1 : 0)).slice(0, n).sort((a, b) => b.u - a.u);
  const k = list.length;
  if (!k) return [];
  // programación dinámica: cada local en un vano posterior al del anterior, con el menor desvío total
  const best = Array.from({ length: k }, () => new Float64Array(n).fill(Infinity)), from = best.map(() => new Int32Array(n).fill(-1));
  for (let j = 0; j < k; j++) {
    let m = j ? Infinity : 0, mi = -1;
    for (let i = 0; i < n; i++) {
      if (j && i > 0 && best[j - 1][i - 1] < m) { m = best[j - 1][i - 1]; mi = i - 1; }
      best[j][i] = m + Math.abs(uc(i) - list[j].u) + able[i];
      from[j][i] = mi;
    }
  }
  let i = 0;
  for (let q = 1; q < n; q++) if (best[k - 1][q] < best[k - 1][i]) i = q;
  const out: Slot[] = [];
  for (let j = k - 1; j >= 0; i = from[j][i], j--) out.unshift({ p: list[j], at: i, i0: i, i1: i });
  // un local ocupa también los escaparates contiguos que nadie reclama, hasta tres vanos
  const taken = new Set(out.map((s) => s.at));
  for (let grew = true; grew;) {
    grew = false;
    for (const s of out) for (const next of [s.i0 - 1, s.i1 + 1]) {
      if (s.i1 - s.i0 >= 2 || next < 0 || next >= n || taken.has(next) || chars[next] !== chars[s.at] || chars[next] !== 'c') continue;
      taken.add(next);
      if (next < s.i0) s.i0 = next; else s.i1 = next;
      grew = true;
    }
  }
  return out;
}

export const rotuloOf = (l: Local, old: boolean): Rotulo => parseRotulo(l.s ?? defaultRotulo(l.k, old, hash(l.x * 3.1 + l.z * 7.7)));

/** Texto del rótulo: sin paréntesis ni coletillas y no más largo de lo que cabe en un local. */
export function signText(name: string) {
  const s = name.replace(/\([^)]*\)/g, '').replace(/["«»“”]/g, '').replace(/,?\s+(s\.?\s?l\.?(u\.?)?|s\.?\s?a\.?|slp|c\.?b\.?)$/i, '').split(/ - | \| |;/)[0].replace(/\s+/g, ' ').trim();
  return s.length > 34 ? s.slice(0, 33).trimEnd() + '…' : s;
}

const W = 4096, MAX_H = 4096, STRIP = 512, PAD = 6;

/**
 * Rótulos de los comercios: solo las letras, en una lámina de un canal (16 MB para toda la ciudad en vez de 64) que se
 * tiñe con el color de vértice. El panel de detrás, si lo hay, es geometría corriente.
 */
export class ShopSigns {
  private readonly builder = new Builder();
  private readonly items: { f: Frame; u: number; v: number; w: number; h: number; d: number; text: string; r: Rotulo }[] = [];

  /** Letras centradas en u y v (metros), dentro de un hueco de w × h. */
  add(f: Frame, u: number, v: number, w: number, h: number, d: number, name: string, r: Rotulo) {
    const t = signText(name);
    if (t) this.items.push({ f, u, v, w, h, d, text: r.caps ? t.toLocaleUpperCase('es') : t, r });
  }

  build(): THREE.Mesh | null {
    if (!this.items.length) return null;
    const c = sheet(W, STRIP);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    // cada texto distinto se dibuja una vez
    const texts = new Map<string, { font: string; text: string; w: number; x: number; y: number }>();
    for (const { text, r } of this.items) texts.set(r.font + text, { font: FONTS[r.font], text, w: 0, x: 0, y: 0 });
    let size = 34, row = 0, rows = 0;
    for (; size >= 14; size -= 2) {
      row = Math.ceil(size * 1.42);
      rows = 1;
      let x = 0;
      for (const t of texts.values()) {
        g.font = t.font.replace('{}', `${size}`);
        t.w = Math.min(W, Math.ceil(g.measureText(t.text).width) + PAD * 2);
        if (x + t.w > W) { x = 0; rows++; }
        t.x = x; t.y = rows - 1;
        x += t.w;
      }
      if (rows * row <= MAX_H) break;
    }
    const H = Math.min(MAX_H, rows * row), data = new Uint8Array(W * H), per = Math.floor(STRIP / row);
    const all = [...texts.values()];
    g.textBaseline = 'middle';
    for (let r0 = 0; r0 < rows; r0 += per) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, W, STRIP);
      g.fillStyle = '#fff';
      for (const t of all) {
        if (t.y < r0 || t.y >= r0 + per) continue;
        g.font = t.font.replace('{}', `${size}`);
        g.fillText(t.text, t.x + PAD, (t.y - r0 + 0.5) * row + 1);
      }
      const n = Math.min(per, rows - r0) * row, px = g.getImageData(0, 0, W, n).data, o = r0 * row * W;
      for (let i = 0; i < W * n && o + i < data.length; i++) data[o + i] = px[i * 4];
    }
    for (const { f, u, v, w, h, d, text, r } of this.items) {
      const t = texts.get(r.font + text)!;
      const k = Math.min(w / t.w, h / row), hw = (t.w * k) / 2, hh = (row * k) / 2;
      const a = t.x / W, b = (t.x + t.w) / W, top = (t.y * row) / H, low = ((t.y + 1) * row) / H;
      // visto desde la calle, u crece hacia la izquierda: el texto se coloca al revés
      quad(this.builder, f.pt(u - hw, v - hh, d), f.pt(u + hw, v - hh, d), f.pt(u - hw, v + hh, d), f.pt(u + hw, v + hh, d), [f.nx, 0, f.nz], r.ink, [b, low, a, low, b, top, a, top]);
    }
    const map = new THREE.DataTexture(data, W, H, THREE.RedFormat);
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 8;
    map.needsUpdate = true;
    const mesh = new THREE.Mesh(this.builder.build(), letteringMaterial(map));
    mesh.name = 'shop-signs';
    return mesh;
  }
}

export function letteringMaterial(map: THREE.Texture) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  m.userData.kind = 'letras';
  // la lámina solo lleva la cobertura de las letras; el color es el del vértice
  m.onBeforeCompile = (s) => { lit(s); s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a *= texture2D( map, vMapUv ).r;'); };
  return m;
}
