import type { Building } from '../types';
import { hash, pick } from './builder';
import { parseFicha, type Ficha } from './ficha';

/** El ladrillo del Mercado, de Santiago y de los bloques de los sesenta. */
export const RED_BRICK = '#d69b84';
export const STONE = ['#e6cc9c', '#dcbf8c', '#ecd5aa', '#d6b784', '#e1c493'];

const GLASS_WALL = /^gran hotel corona sol$/i;

/**
 * Fichas para los edificios que aún no tienen la suya, según época y uso (Catastro). La lista de cada familia repite
 * las fachadas más corrientes que se ven al rellenar fichas; el edificio elige una de forma estable.
 */
const FAMILIES = {
  casco: ['p 3b cpc', 'p b/v cp', 'p 3b/3v cpc', 'e 3b cpc:p', 'p bvb cpc', 'o 3b/3v cpc:p', 'e bv/v cp:p', 'p 2b cp', 'a 3b cpc:p', 'w bvb vpv:p #m'],
  cascoNuevo: ['p 4v cpcc #n', 'P bvvb ccpc', 'p 2(bv) ccpc', 'p V cp #n', 'e bvb cpc:p'],
  casita: ['w vb vpv', 'e 2v vpg', 'r 2v pg', 'e v pv', 'b 2v vpg'],
  casitaVieja: ['w 2v vpv #m', 'e v vp #m', 'o 2v vpv:p #m'],
  antiguo: ['e 3b cpc:p', 'p 3b/3v cpc', 'o 3b cpc:p', 'r 3b cpc:p'],
  bloque60: ['r VtV cpc', 'r 2(tV) ccpc', 'm VtV cpc', 'b tVVt ccpc', 'e tVt cpc', 'r 3V cpc', 'b 3V cpc', 'w VtV cpc', 'p VbbV ccpc'],
  bloque80: ['r VTV cpc', 'r tVt ccpc', 'm VTTV ccpc', 'b VTV cpc', 'P 2(Vb) ccpc', 'r VmV cpc'],
  bloque00: ['P VTV ccpc #n', 'r 3V cpc #n', 'b VTTV ccpc #n', 'p 2(bV) ccpc', 'w VTV cpc #n'],
  servicio: ['P 4V 2(vp)vv', 'b 3V vpv', 'r 4V 2vp2v', 'p 4v 2vp2v'],
  nave: ['w ...v g.p', 'n .v. gp', 'e ..v g.g'],
};

/** `old`: dentro del casco histórico. `seed`: el edificio (sus partes comparten aspecto). */
export function defaultFicha(b: Building, old: boolean, seed: number): Ficha {
  const y = b.y ?? 0;
  const family: keyof typeof FAMILIES =
    old && b.u !== 'i' ? (y >= 1970 ? 'cascoNuevo' : 'casco')
    : b.u === 'i' ? 'nave'
    : b.u === 'p' || b.u === 'o' ? 'servicio'
    : b.h < 9 ? (y && y < 1960 ? 'casitaVieja' : 'casita')
    : y && y < 1950 ? 'antiguo'
    : y >= 2000 ? 'bloque00' : y >= 1978 ? 'bloque80' : 'bloque60';
  return parseFicha(GLASS_WALL.test(b.n ?? '') ? 'z g c:n' : pick(FAMILIES[family], seed * 11 + Math.floor(hash(seed) * 97)));
}
