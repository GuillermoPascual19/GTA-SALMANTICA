import type { FacadeKind } from '../textures';
import type { Building } from '../types';
import { hash, pick } from './builder';

/**
 * Aspecto de los edificios corrientes según su época y su uso (Catastro). Las proporciones salen de una muestra de
 * fotos de fachada del propio Catastro: en el ensanche manda el ladrillo (rojo, pardo o beis) con terrazas voladas,
 * seguido de la arenisca de Villamayor; el revoco es minoría.
 */
export interface Look {
  kind: FacadeKind;
  color: string;
  /** Color del antepecho de las terrazas voladas; null si no tiene. */
  terrace: string | null;
}

/** El ladrillo del Mercado, de Santiago y de los bloques de los sesenta. */
export const RED_BRICK = '#d69b84';
const BRICK_RED = [RED_BRICK, '#cc8f78', '#dcab94'];
const BRICK_BROWN = ['#b8977c', '#a98a74', '#c2a185'];
const BRICK_BEIGE = ['#e0c69c', '#d8bd96', '#e6d2ae', '#cdb592'];
const SANDSTONE = ['#e6cc9c', '#dcc094', '#ecd8b0', '#d9bc90'];
export const STONE = ['#e6cc9c', '#dcbf8c', '#ecd5aa', '#d6b784', '#e1c493'];
const PLASTER = ['#efe3cb', '#f0e9dc', '#e8d2a4', '#e9c9a0', '#dcd6ca'];
/** Revocos pintados del casco: cremas y albero, cerca del tono de la piedra. */
const PAINT_OLD = ['#e8d2a4', '#e6c48a', '#dcb282', '#ead9b6', '#ddc6a0', '#e8d3a8'];
/** Las menos: enlucidos blancos, ocres y almagras como los de la Rúa. */
const PAINT_STRONG = ['#f0ebdf', '#d3a066', '#eee4cc', '#c4785c', '#f2eee6'];
const PARAPET = ['#ece6da', '#e2d8c6', '#d9cdb8'];

const GLASS_WALL = /^gran hotel corona sol$/i;

/** `old`: dentro del casco histórico. `seed`: el edificio (sus partes comparten aspecto). */
export function lookOf(b: Building, old: boolean, seed: number): Look {
  const a = hash(seed * 11 + 3), c = seed * 7 + 1;
  const look = (kind: FacadeKind, palette: readonly string[], terrace = false): Look =>
    ({ kind, color: pick(palette, c), terrace: terrace ? pick(PARAPET, seed * 5 + 2) : null });
  if (GLASS_WALL.test(b.n ?? '')) return look('glass', ['#ffffff']);
  const y = b.y ?? 0;
  if (old) {
    // en el casco la normativa manda piedra y balcones también en lo nuevo
    if (y >= 1960 && a < 0.35) return look('sandstone', SANDSTONE);
    return a < 0.46 ? look('oldBalcony', STONE) : a < 0.72 ? look('oldWindow', STONE) : a < 0.88 ? look('oldPlaster', PAINT_OLD) : look('oldPlaster', PAINT_STRONG);
  }
  if (b.u === 'i') return look('plaster', PLASTER);
  if (b.u === 'p' || b.u === 'o' || b.u === 's') return a < 0.4 ? look('sandstone', SANDSTONE) : a < 0.75 ? look('brick', BRICK_BEIGE) : look('brick', BRICK_RED);
  if (b.h < 9) return y && y < 1960 ? look('oldPlaster', PAINT_OLD) : a < 0.55 ? look('plaster', PLASTER) : look('brick', a < 0.8 ? BRICK_RED : BRICK_BEIGE);
  if (y && y < 1950) return a < 0.4 ? look('oldBalcony', STONE) : look('oldPlaster', PAINT_OLD);
  const brick = (red: number, brown: number) => { const k = hash(seed * 23 + 5); return k < red ? BRICK_RED : k < red + brown ? BRICK_BROWN : BRICK_BEIGE; };
  if (y >= 2000) return a < 0.4 ? look('sandstone', SANDSTONE) : a < 0.8 ? look('brick', brick(0.25, 0.1)) : look('plaster', PLASTER);
  if (y >= 1980) return a < 0.35 ? look('terrace', brick(0.4, 0.2), true) : a < 0.7 ? look('brick', brick(0.4, 0.2)) : look('sandstone', SANDSTONE);
  // años cincuenta a setenta (y lo que no trae fecha)
  return a < 0.45 ? look('terrace', brick(0.4, 0.25), true) : a < 0.7 ? look('brick', brick(0.4, 0.25)) : a < 0.85 ? look('terrace', PLASTER, true) : look('sandstone', SANDSTONE);
}
