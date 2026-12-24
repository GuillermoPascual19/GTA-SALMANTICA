import { describe, expect, it } from 'vitest';
// @ts-ignore: script de datos sin tipos
import { fitWidths } from '../../../scripts/widths.mjs';

const block = (x0: number, x1: number) => [x0, 0, x1, 0, x1, 100, x0, 100];
/** Calle recta de 100 m con fachadas a `a` m a la izquierda y `b` a la derecha de su eje. */
const street = (a: number, b: number, over = {}) => {
  const r = { id: 1, k: 'residential', w: 7.5, o: 1, b: 0, tu: 0, p: [0, 0, 0, 100], ...over };
  return { r, n: fitWidths([r], [block(-a - 10, -a), block(b, b + 10)], new Set([99])) };
};

describe('ancho de las calzadas', () => {
  it('deja acera a los dos lados en una calle estrecha', () => {
    expect(street(4, 4).r.w).toBeCloseTo(5);
    expect(street(3.6, 6).r.w).toBeCloseTo(4.2); // manda el lado más justo
  });
  it('no baja de lo que necesita un coche, dos si es de doble sentido, y el aparcamiento', () => {
    expect(street(2.5, 2.5).r.w).toBeCloseTo(3.4);
    expect(street(3, 3, { o: 0 }).r.w).toBeCloseTo(5);
    expect(street(4, 4, { pk: 1 }).r.w).toBeCloseTo(5.5);
  });
  it('no toca las anchas, los puentes ni las que ya traen su ancho', () => {
    expect(street(9, 9)).toMatchObject({ n: 0, r: { w: 7.5 } });
    expect(street(3, 3, { b: 1 }).r.w).toBe(7.5);
    expect(street(3, 3, { id: 99 }).r.w).toBe(7.5);
    expect(street(3, 3, { k: 'primary' }).r.w).toBe(7.5);
  });
  it('un edificio suelto no estrecha toda la calle', () => {
    const r = { id: 1, k: 'residential', w: 7.5, o: 1, b: 0, tu: 0, p: [0, 0, 0, 100] };
    expect(fitWidths([r], [[3, 0, 9, 0, 9, 20, 3, 20]])).toBe(0);
  });
});
