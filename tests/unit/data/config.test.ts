import { describe, expect, it } from 'vitest';
import { BBOX, CENTER, HALF_SIZE_M, project } from '../../../scripts/config.mjs';

describe('proyección local (scripts/config.mjs)', () => {
  it('la Plaza Mayor es el origen', () => {
    expect(project(CENTER.lat, CENTER.lon)).toEqual([0, 0].map(() => expect.closeTo(0, 6)));
  });

  it('x crece hacia el este y z hacia el sur (convención three.js)', () => {
    const [xe, ze] = project(CENTER.lat, CENTER.lon + 0.001);
    const [xn, zn] = project(CENTER.lat + 0.001, CENTER.lon);
    expect(xe).toBeGreaterThan(0);
    expect(Math.abs(ze)).toBe(0); // puede ser -0: JSON lo escribe como 0
    expect(zn).toBeLessThan(0);
    expect(Math.abs(xn)).toBe(0);
  });

  it('las esquinas del bbox caen a HALF_SIZE_M del centro (±0,1 m)', () => {
    const [x0, z0] = project(BBOX.north, BBOX.west);
    const [x1, z1] = project(BBOX.south, BBOX.east);
    for (const v of [x0, z0]) expect(v).toBeCloseTo(-HALF_SIZE_M, 0);
    for (const v of [x1, z1]) expect(v).toBeCloseTo(HALF_SIZE_M, 0);
  });

  it('redondea a decímetros', () => {
    for (const v of project(40.9661234, -5.6612345)) expect(Math.round(v * 10) / 10).toBe(v);
  });
});
