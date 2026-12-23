import { describe, expect, it } from 'vitest';
import { hash } from '../../../src/build/builder';
import { centroidOf, outsideOf, pointInRing, signedArea, simplifyRing } from '../../../src/geometry';

const square = [0, 0, 10, 0, 10, 10, 0, 10];

describe('geometría (src/geometry.ts)', () => {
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

  it('simplifyRing quita los quiebros de centímetros y respeta las esquinas', () => {
    // fachada de 20 m con dos quiebros de 10 cm: debe quedar un rectángulo de 4 vértices
    const noisy = [0, 0, 7, 0.1, 13, -0.05, 20, 0, 20, 10, 0, 10];
    const s = simplifyRing(noisy, 0.25);
    expect(s.length / 2).toBe(4);
    expect(Math.abs(signedArea(s))).toBeCloseTo(200, -1);
    // un entrante de 2 m no es ruido: se queda
    const notch = [0, 0, 8, 0, 8, 2, 12, 2, 12, 0, 20, 0, 20, 10, 0, 10];
    expect(simplifyRing(notch, 0.25).length).toBe(notch.length);
  });

  it('outsideOf corta un camino al entrar en una plaza y lo sigue al salir', () => {
    const way = [-10, 5, 0, 5, 20, 5];
    const [a, b, ...rest] = outsideOf(way, [square]);
    expect(rest).toHaveLength(0);
    expect(a).toEqual([-10, 5, 0, 5]);
    expect(b).toEqual([10, 5, 20, 5]);
    expect(outsideOf([2, 2, 8, 8], [square])).toEqual([]);
    const far = [30, 0, 40, 0];
    expect(outsideOf(far, [square])).toEqual([far]);
  });
});
