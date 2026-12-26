import { describe, expect, it } from 'vitest';
import { shotFilter } from '../../../scripts/shots-filter.mjs';

const names = ['casa-conchas', 'clerecia', 'clerecia-torres', 'foto-javier', 'ribera', 'ribera-oeste'];
const pick = (text?: string) => names.filter(shotFilter(text));

describe('shotFilter', () => {
  it('sin filtro pasan todos', () => {
    expect(pick()).toEqual(names);
  });

  it('busca el texto en cualquier parte, sin distinguir mayúsculas', () => {
    expect(pick('CONCHAS')).toEqual(['casa-conchas']);
  });

  it('admite inicio, final, nombre exacto y varias opciones', () => {
    expect(pick('^foto-')).toEqual(['foto-javier']);
    expect(pick('oeste$')).toEqual(['ribera-oeste']);
    expect(pick('^ribera$')).toEqual(['ribera']);
    expect(pick('conchas|^foto-')).toEqual(['casa-conchas', 'foto-javier']);
  });

  it('toma como texto los demás signos de una expresión regular', () => {
    expect(pick('(a+)+$')).toEqual([]);
    expect(pick('c.e')).toEqual([]);
    expect(pick('[')).toEqual([]);
  });
});
