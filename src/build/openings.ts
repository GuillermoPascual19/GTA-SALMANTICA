import * as THREE from 'three';
import { canvas, curtain, glass, reveal, rng, shutter } from '../textures';
import type { Joinery } from './ficha';

/**
 * Lámina de huecos: ventanas, balcones, miradores, escaparates, portales y barandillas, dibujados por código en una sola
 * textura. facade.ts coloca cada hueco como un rectángulo sobre el muro, así un mismo dibujo vale para cualquier
 * fachada y toda la ciudad los pinta en una llamada por baldosa.
 */
const CELL = 256, GRID = 8;
type G = CanvasRenderingContext2D;
type Draw = (g: G, r: () => number) => void;

const WOOD: Record<Joinery, string> = { b: '#e9e6df', m: '#6b4630', v: '#4c5f49', n: '#34363a' };
const JOINERY = Object.keys(WOOD) as Joinery[];
const S = CELL;

/** Hojas acristaladas: `n` hojas con su marco; `rail`, travesaño a esa altura (0–1). */
function leaves(g: G, n: number, color: string, t = 9, rail = 0, x = 0, y = 0, w = S, h = S) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  const lw = w / n;
  for (let i = 0; i < n; i++) {
    const gx = x + i * lw + t, gw = lw - t * 2;
    if (rail) { glass(g, gx, y + t, gw, h * rail - t * 1.5); glass(g, gx, y + h * rail + t * 0.5, gw, h * (1 - rail) - t * 1.5); } else glass(g, gx, y + t, gw, h - t * 2);
  }
}
/** Persiana enrollable bajada hasta `k` (0–1). */
function blind(g: G, k: number, color = '#d9d4c8') {
  const h = S * k;
  g.fillStyle = color;
  g.fillRect(0, 0, S, h);
  g.fillStyle = 'rgba(0,0,0,0.13)';
  for (let y = 4; y < h; y += 8) g.fillRect(0, y, S, 2);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, h, S, 4);
}
/** Recorta en arco de medio punto lo ya dibujado: la barandilla y el arco usan el mismo descarte por transparencia. */
function archCut(g: G, w: number, h: number) {
  // el radio en píxeles sigue la proporción real del hueco (w × h metros)
  const ry = (S * (w / 2)) / h;
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = '#000';
  g.beginPath();
  g.ellipse(S / 2, ry, S / 2, ry, 0, Math.PI, 0);
  g.lineTo(S, S);
  g.lineTo(0, S);
  g.fill();
  g.globalCompositeOperation = 'source-over';
}
const shade = (g: G, depth = 12) => reveal(g, 0, 0, S, S, depth);

function shop(g: G, r: () => number, sign: string, frame: string, doorAt: number) {
  g.fillStyle = frame;
  g.fillRect(0, 0, S, S);
  g.fillStyle = sign;
  g.fillRect(0, 0, S, 40);
  g.fillStyle = 'rgba(250,240,215,0.85)';
  for (let x = 60 + r() * 20; x < 190; x += 14 + r() * 5) g.fillRect(x, 14, 8 + r() * 4, 13); // letras a lo lejos
  const panes = 3, w = S / panes;
  for (let i = 0; i < panes; i++) {
    const door = i === doorAt, x = i * w + 5;
    glass(g, x, 48, w - 10, door ? 202 : 176);
    g.fillStyle = 'rgba(255,232,185,0.34)';
    g.fillRect(x, 120, w - 10, door ? 130 : 104);
    if (door) { g.fillStyle = frame; g.fillRect(x + w - 24, 140, 5, 44); continue; }
    // género: bultos apagados sobre una tarima y un cartel
    for (let k = 0; k < 3; k++) {
      g.fillStyle = `hsla(${r() * 360},${6 + r() * 16}%,${40 + r() * 35}%,0.6)`;
      const h = 14 + r() * 52, bw = 10 + r() * 10;
      g.beginPath();
      g.ellipse(x + 14 + k * 24, 212 - h / 2, bw / 2, h / 2, 0, 0, 7);
      g.fill();
    }
    g.fillStyle = 'rgba(225,215,195,0.55)';
    g.fillRect(x, 210, w - 10, 14);
    if (r() < 0.6) { g.fillStyle = 'rgba(240,236,226,0.6)'; g.fillRect(x + 8 + r() * 30, 62, 24, 32); }
  }
  shade(g, 6);
}
function rollerShutter(g: G, color: string, y = 0) {
  g.fillStyle = color;
  g.fillRect(0, y, S, S - y);
  g.fillStyle = 'rgba(0,0,0,0.2)';
  for (let i = y + 6; i < S; i += 10) g.fillRect(0, i, S, 3);
}
function doorway(g: G, wood: string, top: number) {
  g.fillStyle = wood;
  g.fillRect(0, 0, S, S);
  if (top) glass(g, 12, 10, S - 24, top - 14);
  for (const x of [14, S / 2 + 6]) for (const [y, h] of [[top + 10, (S - top) * 0.52], [top + 24 + (S - top) * 0.52, (S - top) * 0.32]]) {
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(x, y, S / 2 - 20, h);
    g.fillStyle = 'rgba(255,235,200,0.12)';
    g.fillRect(x + 7, y + 7, S / 2 - 34, h - 14);
  }
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(S / 2 - 2, top, 4, S);
  g.fillStyle = '#c9a85a';
  g.fillRect(S / 2 - 14, top + (S - top) * 0.5, 7, 12);
  shade(g, 14);
}

const TILES: Record<string, Draw> = {};
for (const j of JOINERY) {
  const c = WOOD[j], old = j === 'm' || j === 'v';
  TILES['v0' + j] = (g, r) => { leaves(g, 2, c, 14, old ? 0.3 : 0); curtain(g, r, 16, 16, S - 32, S - 32); g.globalAlpha = 0.45; leaves(g, 2, c, 14, old ? 0.3 : 0); g.globalAlpha = 1; shade(g); };
  TILES['v1' + j] = (g) => { leaves(g, 2, c, 14); if (old) shutter(g, 0, 0, S, S, c); else blind(g, 0.45); shade(g); };
  TILES['b0' + j] = (g, r) => { leaves(g, 2, c, 14, 0.24); g.globalAlpha = 0.5; curtain(g, r, 16, 74, S - 32, S - 90); g.globalAlpha = 1; g.fillStyle = c; g.fillRect(S / 2 - 12, 0, 24, S); g.fillRect(0, S * 0.78, S, S * 0.22); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(18, S * 0.82, S / 2 - 36, 38); g.fillRect(S / 2 + 18, S * 0.82, S / 2 - 36, 38); shade(g); };
  TILES['b1' + j] = (g) => { leaves(g, 2, c, 14, 0.24); if (old) shutter(g, 0, 0, S, S, c); else blind(g, 0.6); shade(g); };
  TILES['g' + j] = (g, r) => {
    leaves(g, 3, c, 7, 0.26);
    g.globalAlpha = 0.35; curtain(g, r, 8, 74, S - 16, 120); g.globalAlpha = 1;
    g.fillStyle = c;
    for (let i = 0; i <= 3; i++) g.fillRect(Math.min(S - 8, Math.max(0, (S * i) / 3 - 7)), 0, 14, S);
    g.fillRect(0, S * 0.76, S, S * 0.24);
    g.fillStyle = 'rgba(0,0,0,0.16)';
    for (let i = 0; i < 3; i++) g.fillRect((S * i) / 3 + 14, S * 0.8, S / 3 - 28, S * 0.15);
  };
  TILES['a' + j] = (g) => { leaves(g, 2, c, 14, 0.36); shade(g, 14); archCut(g, 1.15, 1.75); };
}
for (const [j, c] of [['b', WOOD.b], ['n', '#54575b']] as const) {
  TILES['V0' + j] = (g, r) => { leaves(g, 3, c, 7); curtain(g, r, 10, 10, S - 20, S - 20); g.globalAlpha = 0.4; leaves(g, 3, c, 7); g.globalAlpha = 1; blind(g, 0.16); shade(g, 9); };
  TILES['V1' + j] = (g) => { leaves(g, 3, c, 7); blind(g, 0.62); shade(g, 9); };
}
TILES.q = (g) => { leaves(g, 1, '#8a8174', 20); shade(g, 24); };
TILES.t0 = (g, r) => { leaves(g, 3, '#d5d2ca', 7); curtain(g, r, 90, 8, 80, S - 16); blind(g, 0.2); g.fillStyle = 'rgba(15,12,8,0.42)'; g.fillRect(0, 0, S, 60); shade(g, 20); };
TILES.t1 = (g) => { leaves(g, 3, '#8d8a84', 7); blind(g, 0.55); g.fillStyle = 'rgba(15,12,8,0.42)'; g.fillRect(0, 0, S, 60); shade(g, 20); };
['#1f2a3a', '#5c2322', '#2c3b30', '#34302c', '#8a6a35'].forEach((sign, i) => { TILES['c' + i] = (g, r) => shop(g, r, sign, i % 2 ? '#2b2c2e' : '#4a4640', i % 3); });
TILES.c5 = (g) => { rollerShutter(g, '#9b9a96', 38); g.fillStyle = '#5d5a55'; g.fillRect(0, 0, S, 38); shade(g, 8); };
TILES.C0 = (g, r) => { shop(g, r, '#2b2622', '#3a332c', 1); archCut(g, 2.6, 3.3); };
TILES.C1 = (g, r) => { shop(g, r, '#3a2a20', '#54402e', 0); archCut(g, 2.6, 3.3); };
TILES.p0 = (g) => doorway(g, '#5a3a26', 60);
TILES.p1 = (g) => doorway(g, '#3f2c20', 0);
TILES.p2 = (g) => { leaves(g, 2, '#46423c', 12, 0.24); g.fillStyle = 'rgba(10,8,6,0.35)'; g.fillRect(0, 0, S, S); g.fillStyle = '#b89a5a'; g.fillRect(S / 2 - 20, 120, 6, 60); shade(g, 16); };
TILES.P0 = (g) => { doorway(g, '#5b3f2a', 74); archCut(g, 2, 3.1); };
TILES.g0 = (g) => { rollerShutter(g, '#8c8c88'); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(S * 0.7, 90, 3, S); shade(g, 10); };
TILES.g1 = (g) => { rollerShutter(g, '#5d4a3a'); shade(g, 10); };
TILES.r0 = (g) => { // ventana baja con reja
  leaves(g, 2, WOOD.m, 14); shade(g, 14);
  g.fillStyle = '#1f2022';
  for (let i = 0; i < 9; i++) g.fillRect(4 + i * 30, 0, 7, S);
  for (const y of [30, 124, 220]) g.fillRect(0, y, S, 7);
};
TILES.s = (g) => { const k = g.createLinearGradient(0, 0, 0, S); k.addColorStop(0, '#15120e'); k.addColorStop(1, '#4a4238'); g.fillStyle = k; g.fillRect(0, 0, S, S); archCut(g, 2.8, 3.5); };
const rail = (bars: number, bulge: boolean): Draw => (g) => {
  g.fillStyle = '#232426';
  for (let i = 0; i < bars; i++) g.fillRect(((i + 0.5) * S) / bars - 3, 0, 6, S);
  g.fillRect(0, 0, S, 13);
  g.fillRect(0, S - 12, S, 12);
  if (bulge) { g.lineWidth = 5; g.strokeStyle = '#232426'; for (let i = 0; i < bars; i += 2) { g.beginPath(); g.ellipse(((i + 1) * S) / bars, S * 0.55, S / bars / 2, 40, 0, 0, 7); g.stroke(); } }
};
TILES.i0 = rail(10, false);
TILES.i1 = rail(8, true);
TILES.w = (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); }; // liso, lo tiñe el color de vértice

const KEYS = Object.keys(TILES);
export type Tile = string;

/** Rectángulo [u0, v0, u1, v1] de una pieza en la lámina. */
export function tileUV(key: Tile): readonly [number, number, number, number] {
  const uv = UVS.get(key);
  if (!uv) throw new Error(`Hueco desconocido: ${key}`);
  return uv;
}
const UVS = new Map(KEYS.map((k, i) => {
  const e = 2 / (CELL * GRID), x = (i % GRID) / GRID, y = 1 - Math.floor(i / GRID) / GRID;
  return [k, [x + e, y - 1 / GRID + e, x + 1 / GRID - e, y - e] as const];
}));

export function openingsAtlas() {
  if (KEYS.length > GRID * GRID) throw new Error('No caben los huecos en la lámina');
  const t = canvas(CELL * GRID, (g) => KEYS.forEach((k, i) => {
    // cada pieza se dibuja aparte: los recortes en arco no deben tocar a las vecinas
    const c = document.createElement('canvas');
    c.width = c.height = CELL;
    TILES[k](c.getContext('2d')!, rng(i * 97 + 13));
    g.drawImage(c, (i % GRID) * CELL, Math.floor(i / GRID) * CELL);
  }));
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
