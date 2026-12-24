import { describe, expect, it } from 'vitest';
import { Builder } from '../../../src/build/builder';
import { roadMarkings } from '../../../src/markings';
import type { City } from '../../../src/types';

/** ¿Alguna marca de la avenida, que va por z = 0, pasa entre a y z? */
function painted(b: Builder, a: number, z: number) {
  const pos = b.build().getAttribute('position');
  for (let i = 0; i < pos.count; i += 3) {
    const xs = [0, 1, 2].map((k) => pos.getX(i + k)), zs = [0, 1, 2].map((k) => Math.abs(pos.getZ(i + k)));
    if (Math.max(...zs) < 6 && Math.min(...xs) < z && Math.max(...xs) > a) return true;
  }
  return false;
}
const road = (p: number[], n: string) => ({ id: n, n, k: 'secondary', w: 14, o: 1, b: 0, tu: 0, l: 0, s: 'f', ln: 4, p });

describe('marcas viales', () => {
  it('los carriles se cortan desde la detención hasta el otro lado del cruce y siguen después', () => {
    const b = new Builder();
    // la calle que cruza es estrecha y la detención queda a 14 m de ella
    const city = {
      roads: [road([-100, 0, 100, 0], 'Avenida'), { ...road([0, -60, 0, 60], 'Avenida'), id: 'x', w: 6, ln: 1 }],
      signals: [{ p: [-14, 0], d: [1, 0], w: 14, o: 1, g: 0, f: 0 }],
    };
    roadMarkings(b, city as unknown as City, 0, (r) => ({ p: r.p }));
    expect(painted(b, -13.5, 3)).toBe(false);
    expect(painted(b, -30, -15)).toBe(true);
    expect(painted(b, 6, 30)).toBe(true);
  });
});
