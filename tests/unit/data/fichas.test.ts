import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFicha } from '../../../src/build/ficha';
import { estimate, spread, workOrder } from '../../../scripts/fichas-orden.mjs';

const fichas: Record<string, string> = JSON.parse(readFileSync('data/fichas.json', 'utf8'));
const building = (i: number, o = {}) => ({ ref: `R${i}`, g: i, calle: `Calle ${i % 7}`, x: (i % 20) * 30, z: Math.floor(i / 20) * 30, ancho: 12, rumbo: 0, plantas: 4, alto: 14, ano: 1970, uso: '1_residential', ...o });

describe('data/fichas.json', () => {
  it('todas las fichas se entienden y las referencias tienen forma de catastral', () => {
    const wrong = Object.entries(fichas).flatMap(([ref, code]) => {
      if (!/^[0-9A-Z]{12,14}$/.test(ref)) return [ref];
      if (code === '?') return [];
      try { parseFicha(code); return []; } catch (e) { return [(e as Error).message]; }
    });
    expect(wrong).toEqual([]);
  });
});

describe('reparto del trabajo de fichas', () => {
  const index = Array.from({ length: 200 }, (_, i) => building(i, i < 100 ? { ano: 1900, plantas: 2 } : {}));
  const known = Object.fromEntries(index.filter((_, i) => i % 2).map((e) => [e.ref, e.ano === 1900 ? 'p 3b 3C' : 'r 3T 3c']));

  it('la estimación copia de un edificio de la misma época y no toca los revisados', () => {
    const guess = estimate(index, known);
    expect(guess.size).toBe(100);
    expect(guess.has('R1')).toBe(false);
    expect(guess.get('R0')).toBe('p 3b 3C');
    expect(guess.get('R198')).toBe('r 3T 3c');
    expect(estimate(index, known)).toEqual(guess);
  });
  it('sin apenas fichas no se estima nada', () => expect(estimate(index, { R1: 'p 3b 3C' }).size).toBe(0));
  it('la muestra repartida no repite y evita lo revisado', () => {
    const got = spread(index, known, 10).map((e) => e.ref);
    expect(new Set(got).size).toBe(10);
    expect(got.every((r) => !(r in known))).toBe(true);
  });
  it('el orden de trabajo tiene todos los edificios una vez', () => expect(new Set(workOrder(index).map((e) => e.ref)).size).toBe(200));
});
