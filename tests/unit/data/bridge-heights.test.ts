import { describe, expect, it } from 'vitest';
import { DECK_STEP, measureDeck } from '../../../scripts/bridge-heights.mjs';
import { latLonToUtm30, utm30ToLatLon } from '../../../scripts/utm.mjs';

/** Río de 60 m (x entre -30 y 30) a 770 m; orillas a 776 m. */
const mdt = (x: number) => (Math.abs(x) < 30 ? 770 : 776);

describe('UTM 30N', () => {
  it('ida y vuelta con precisión submilimétrica', () => {
    for (const [lat, lon] of [[40.96503, -5.66405], [40.958, -5.67], [41.5, -3]]) {
      const [E, N] = latLonToUtm30(lat, lon);
      const [la, lo] = utm30ToLatLon(E, N);
      expect(Math.abs(la - lat)).toBeLessThan(1e-8);
      expect(Math.abs(lo - lon)).toBeLessThan(1e-8);
    }
    // el meridiano central del huso 30 (3° O) cae en E = 500 000
    expect(latLonToUtm30(40, -3)[0]).toBeCloseTo(500000, 3);
  });
});

describe('altura de los puentes con el LiDAR (scripts/bridge-heights.mjs)', () => {
  it('mide el tablero sobre el río respecto a la Plaza Mayor', () => {
    const mds = (x: number) => (Math.abs(x) < 30 ? 777 : 776); // el tablero, 7 m sobre el agua
    const dk = measureDeck([-40, 0, 40, 0], 6, mds, mdt, 800)!;
    expect(dk).toHaveLength(Math.round(80 / DECK_STEP) + 1);
    expect(dk[Math.floor(dk.length / 2)]).toBeCloseTo(-23); // 777 - 800
    expect(dk[0]).toBeCloseTo(-24);
  });

  it('una farola o una copa sobre el tablero no lo levanta', () => {
    const mds = (x: number) => (Math.abs(x) < 30 ? (Math.abs(x - 10) < 3 ? 790 : 777) : 776);
    const dk = measureDeck([-40, 0, 40, 0], 6, mds, mdt, 800)!;
    expect(Math.max(...dk)).toBeLessThan(-23 + 2.6);
  });

  it('si el LiDAR no ve tablero (puente posterior al vuelo) no inventa una altura', () => {
    expect(measureDeck([-40, 0, 40, 0], 6, mdt, mdt, 800)).toBeNull();
  });

  it('una pasarela bajo los árboles no se sube a las copas', () => {
    const canopy = (x: number) => (Math.abs(x) < 30 ? 790 : 776); // 14 m sobre las orillas: son árboles
    expect(measureDeck([-40, 0, 40, 0], 3, canopy, mdt, 800)).toBeNull();
  });

  it('fuera del ráster no devuelve nada', () => {
    expect(measureDeck([-40, 0, 40, 0], 6, () => NaN, mdt, 800)).toBeNull();
  });
});
