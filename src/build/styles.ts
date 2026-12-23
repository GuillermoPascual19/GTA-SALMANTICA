import type { Building } from '../types';
import { hash, shade } from './builder';
import { box, panel } from './frame';
import { buttressAt, gallery, INK, windowAt } from './kit';
import { RED_BRICK } from './looks';
import type { Face, Paints } from './site';

/** Familias de edificio: cada una viste sus muros con las mismas piezas del kit en distinta proporción. */
export type Style = 'church' | 'gothic' | 'palace' | 'convent' | 'civic' | 'market' | 'plain';

const CHURCH = /catedral|iglesia|parroquia|capilla|ermita|clerec/i;
const CONVENT = /convento|monasterio|carmelitas|claustro|úrsulas|adoratrices|dueñas/i;
const PALACE = /palacio|casa de (las conchas|las muertes|doña|don |francisco|santa teresa|la salina)|casino|escuelas (mayores|menores)|hospital del estudio|colegio del esp|hospedería de|museo de salamanca|colegio mayor arzobispo|torre del|museo catedralicio|casa del regidor/i;
const CIVIC = /colegio de (anaya|calatrava|cuenca)|banco de españa|diputación|correos|subdelegación|delegación de hacienda|archivo|biblioteca universitaria|facultad de (geografía|traducción)|aulario|centro documental|casa-museo|casa lis|palacio de justicia|teatro/i;
const PLAIN = /palacio de congresos/i;
const MODERN = /deport|nuev[ao] del arrabal/i;
const GOTHIC = /catedral nueva|san esteban|dueñas|clara|sancti|úrsulas|bernardas/i;

/** Estilo de un edificio singular, o null si es un edificio corriente. */
export function styleOf(b: Building): Style | null {
  const n = b.n ?? b.of ?? '';
  if (/mercado central/i.test(n)) return 'market';
  if (PLAIN.test(n)) return 'plain';
  if (MODERN.test(n)) return null;
  if (CHURCH.test(n) || /^(cathedral|church|chapel)$/.test(b.t ?? '')) return GOTHIC.test(n) ? 'gothic' : 'church';
  // la iglesia de un convento sobresale del resto: San Esteban, las Bernardas
  if (CONVENT.test(n) && b.h > 23) return GOTHIC.test(n) ? 'gothic' : 'church';
  if (CONVENT.test(n) || /^(monastery|convent)$/.test(b.t ?? '')) return 'convent';
  if (PALACE.test(n) || /^(castle|tower)$/.test(b.t ?? '')) return 'palace';
  return CIVIC.test(n) ? 'civic' : null;
}

/** Viste un paño visible según su estilo. `seed` da variedad estable entre edificios. */
export function dressWall(p: Paints, a: Face, style: Style, color: string, seed: number) {
  const { f, h, from } = a;
  const lt = shade(color, 1.06);
  const see = h - from;
  const elevated = a.solid.y0 > a.solid.g0 + 6;
  if (elevated || (f.len < 7 && a.solid.top - a.solid.g0 > 24)) {
    // cuerpos altos y estrechos (torres, cimborrios): vano de campanas
    if (f.len < 1.6 || see < 3.5) return;
    const w = Math.min(1.8, f.len * 0.36), hh = Math.min(5, see * 0.62), n = f.len > 6 ? 2 : 1;
    for (let i = 0; i < n; i++) windowAt(p, f, (f.len * (i + 0.5)) / n, h - hh - see * 0.18, w, hh, lt, { kind: style === 'gothic' ? 'pointed' : 'round', glass: INK.dark });
    return;
  }
  if (f.len < 2.6 || see < 2.8) return;
  if (from < 0.5 && !a.hole) box(p.trim, f, 0, f.len, 0, 1, 0, 0.12, shade(color, 0.85)); // zócalo
  const row = (v: number, every: number, draw: (u: number, i: number) => void) => {
    if (v < from + 0.3) return;
    const n = Math.max(1, Math.round(f.len / every));
    for (let i = 0; i < n; i++) draw((f.len * (i + 0.5)) / n, i);
  };
  if (style === 'plain') {
    // sillería lisa contemporánea con troneras altas
    row(h * 0.45, 7, (u) => windowAt(p, f, u, h * 0.45, 0.7, h * 0.4, color, { frame: 0.08 }));
    return;
  }
  if (style === 'church' || style === 'gothic') {
    const pointed = style === 'gothic', bay = 6.8;
    if (see < 5) return;
    const wh = Math.min(pointed ? 7.5 : 4.2, see * 0.42);
    const w = Math.min(pointed ? 2.3 : 1.4, f.len * 0.3, wh * 0.45);
    row(Math.max(from + 1, h * 0.5), bay, (u) => windowAt(p, f, u, Math.max(from + 1, h * 0.5), w, wh, lt, {
      kind: pointed ? 'pointed' : 'round', lights: pointed && w > 1.7 ? 2 : 1, frame: 0.28,
    }));
    if (from < 1 && f.len > 12 && h > 9) {
      const n = Math.round(f.len / bay);
      for (let i = 0; i <= n; i++) buttressAt(p.stone, f, Math.min(f.len - 0.7, Math.max(0.7, (f.len * i) / n)), h * 0.86, 1.3, 1.1, color, pointed ? 3.4 : 0);
    }
    return;
  }
  const fh = style === 'convent' ? 4.4 : style === 'civic' ? 4.3 : 4.8;
  const floors = Math.max(1, Math.round(h / fh)), step = h / floors;
  for (let k = 0; k < floors; k++) {
    const v = k * step;
    if (k > 0 && v > from) box(p.trim, f, 0, f.len, v - 0.14, v + 0.1, 0, 0.18, lt); // imposta
    if (style === 'convent') {
      const hh = Math.min(1.7, step * 0.42);
      row(v + step * 0.36, 4.6, (u, i) => { if (hash(seed * 31 + i + k * 97) < 0.85) windowAt(p, f, u, v + step * 0.36, 0.95, hh, lt, { grille: k === 0, frame: 0.16 }); });
    } else if (style === 'civic') {
      const hh = step * 0.56;
      row(v + step * 0.24, 3.6, (u) => windowAt(p, f, u, v + step * 0.24, 1.25, hh, lt, { kind: k === 0 ? 'segment' : 'flat', head: k === 1 ? 'pediment' : 'lintel', grille: k === 0 }));
    } else if (k === 0) {
      row(v + step * 0.42, 5, (u) => windowAt(p, f, u, v + step * 0.42, 1.1, step * 0.36, lt, { grille: true, head: 'lintel' }));
    } else if (k === floors - 1 && floors > 2 && f.len > 7) {
      if (v + step * 0.2 > from) gallery(p, f, 0.5, f.len - 0.5, v + step * 0.14, v + step * 0.86, lt);
    } else {
      row(v + 0.3, 4.6, (u) => windowAt(p, f, u, v + 0.3, 1.35, step * 0.62, lt, { balcony: true, head: hash(seed) < 0.6 ? 'pediment' : 'lintel' }));
    }
  }
}

/** Claustro: dos pisos de arquerías en los patios grandes de conventos, palacios y colegios. */
export function cloisterWall(p: Paints, a: Face, color: string, pointed: boolean) {
  const { f, h, from } = a;
  if (f.len < 6 || h < 4 || from > 1) return;
  const lt = shade(color, 1.06), low = Math.min(5, h > 8 ? h * 0.5 : h - 0.4);
  gallery(p, f, 0.3, f.len - 0.3, 0, low, lt, 3.3, pointed ? 'pointed' : 'round');
  if (h > 8) gallery(p, f, 0.3, f.len - 0.3, low + 0.3, h - 0.3, lt, 3.3 / 2, 'round');
}

/** Mercado de hierro y ladrillo (1909): cuerpo bajo de piedra con puertas de arco y, encima, ventanales entre machones. */
export function marketWall(p: Paints, a: Face) {
  const { f, h, from } = a;
  if (from > 1 || f.len < 3) return;
  const stone = '#e2cfa8', n = Math.max(1, Math.round(f.len / 5.2)), s = f.len / n, low = h * 0.4;
  box(p.stone, f, 0, f.len, 0, low, 0, 0.2, stone);
  box(p.stone, f, 0, f.len, low - 0.2, low + 0.15, 0, 0.4, stone);
  for (let i = 0; i < n; i++) {
    const u = s * (i + 0.5), w = s * 0.74, v = low + 0.9, hh = h - v - 0.5;
    windowAt(p, f.out(0.2), u, i % 2 ? 0.9 : 0.1, 1.3, low - (i % 2 ? 1.9 : 1), stone, { kind: 'round', glass: INK.dark });
    windowAt(p, f, u, v, w, hh, INK.iron, { kind: 'round', lights: 5, frame: 0.12, glass: '#8a9a98' });
    for (const t of [0.25, 0.5]) panel(p.plain, f, u - w / 2, u + w / 2, v + hh * t, v + hh * t + 0.07, 0.1, INK.iron);
  }
  for (let i = 0; i <= n; i++) box(p.brick, f, Math.max(0, i * s - 0.35), Math.min(f.len, i * s + 0.35), low, h, 0, 0.28, RED_BRICK);
}
