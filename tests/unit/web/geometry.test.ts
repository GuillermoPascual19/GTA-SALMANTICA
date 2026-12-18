import { describe, expect, it } from 'vitest';
import { centroidOf, hash, pointInRing, signedArea } from '../../../src/city';

const square = [0, 0, 10, 0, 10, 10, 0, 10];

describe('geometría (src/city.ts)', () => {
  it('signedArea: el signo depende del sentido del anillo', () => {
    expect(signedArea(square)).toBe(100);
    const reversed = [0, 10, 10, 10, 10, 0, 0, 0];
    expect(signedArea(reversed)).toBe(-100);
  });

  it('centroidOf promedia los vértices', () => {
    expect(centroidOf(square)).toEqual([5, 5]);
  });

  it('pointInRing distingue dentro, fuera y polígonos cóncavos', () => {
    expect(pointInRing(5, 5, square)).toBe(true);
    expect(pointInRing(15, 5, square)).toBe(false);
    const l = [0, 0, 10, 0, 10, 4, 4, 4, 4, 10, 0, 10]; // forma de L
    expect(pointInRing(2, 8, l)).toBe(true);
    expect(pointInRing(8, 8, l)).toBe(false);
  });

  it('hash es estable y está en [0, 1]', () => {
    const values = Array.from({ length: 1000 }, (_, i) => hash(i));
    expect(values.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(hash(1234)).toBe(hash(1234));
    expect(new Set(values).size).toBeGreaterThan(990);
  });
});
