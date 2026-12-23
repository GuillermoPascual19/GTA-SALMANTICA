import { describe, expect, it } from 'vitest';
import { measureHeight, sampleHeights } from '../../../scripts/building-heights.mjs';

const nave = { r: [0, 0, 40, 0, 40, 20, 0, 20], holes: [] };
/** Tejado a dos aguas: alero a 12 m y cumbrera a 18 m. */
const gable = (_x: number, z: number) => 18 - Math.abs(z - 10) * 0.6;

describe('altura de edificios con LiDAR', () => {
  it('en un monumento da la cumbrera y lo que sube el tejado', () => {
    const m = measureHeight(nave, gable, { monument: true, h0: 4.3 })!;
    expect(m.h).toBeGreaterThan(17);
    expect(m.h).toBeLessThanOrEqual(18);
    expect(m.rh).toBeGreaterThan(4);
  });

  it('en un edificio corriente corrige las plantas con un tope', () => {
    expect(measureHeight(nave, () => 15, { monument: false, h0: 14 })!.h).toBe(15);
    expect(measureHeight(nave, () => 40, { monument: false, h0: 14 })!.h).toBe(20);
  });

  it('sin muestras suficientes no inventa', () => {
    expect(measureHeight({ r: [0, 0, 4, 0, 4, 4, 0, 4], holes: [] }, () => 15, { monument: false, h0: 7 })).toBeNull();
    expect(measureHeight(nave, () => NaN, { monument: true, h0: 7 })).toBeNull();
    expect(measureHeight(nave, () => 0.5, { monument: true, h0: 7 })).toBeNull();
  });

  it('los patios no cuentan', () => {
    const holes = [[10, 5, 30, 5, 30, 15, 10, 15]];
    expect(sampleHeights({ ...nave, holes }, () => 1).length).toBeLessThan(sampleHeights(nave, () => 1).length);
  });
});
