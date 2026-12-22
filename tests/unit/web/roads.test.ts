import { describe, expect, it } from 'vitest';
import { CarriagewayIndex, smoothRoads } from '../../../src/roads';
import { groundY, setTerrain, smoothUnderRoads, type TerrainFile } from '../../../src/terrain';
import type { Road } from '../../../src/types';

const road = (p: number[], extra: Partial<Road> = {}): Road => ({ id: 1, n: 'Calle', k: 'residential', w: 8, o: 0, b: 0, tu: 0, l: 0, p, ...extra });

/** Rejilla de 41×41 cada 8 m, llana salvo baches de ±0,5 m en damero (como el ruido del MDT bajo las calles). */
function bumpyTerrain(): TerrainFile {
  const n = 41;
  const h = new Int16Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = (i + j) % 2 ? 5 : -5; // decímetros
  let bin = '';
  for (const b of new Uint8Array(h.buffer)) bin += String.fromCharCode(b);
  return { meta: { attribution: 'prueba', baseElevation: 800 }, origin: [-160, -160], step: 8, n, h: btoa(bin) };
}

/** Mayor salto de altura entre nodos vecinos a lo largo de z = `z`, entre x = -40 y 40. */
function roughness(z: number) {
  let m = 0;
  for (let x = -40; x < 40; x += 8) m = Math.max(m, Math.abs(groundY(x + 8, z) - groundY(x, z)));
  return m;
}

describe('rasante de las calles (smoothUnderRoads)', () => {
  it('alisa el relieve bajo la calzada y deja igual lo que queda lejos', () => {
    setTerrain(bumpyTerrain());
    const farBefore = roughness(-120);
    expect(roughness(0)).toBeCloseTo(1, 5);
    smoothUnderRoads([road([-100, 0, 100, 0])]);
    expect(roughness(0)).toBeLessThan(0.1);
    expect(roughness(-120)).toBeCloseTo(farBefore, 5);
  });

  it('no alisa bajo puentes, túneles, sendas ni escaleras', () => {
    const roads = [
      road([0, 0, 10, 0]), road([0, 0, 10, 0], { b: 1 }), road([0, 0, 10, 0], { tu: 1 }),
      road([0, 0, 10, 0], { k: 'footway' }), road([0, 0, 10, 0], { k: 'steps' }), road([0, 0, 10, 0], { k: 'pedestrian' }),
    ];
    expect(smoothRoads(roads).map((r) => [r.k, r.b, r.tu])).toEqual([['residential', 0, 0], ['pedestrian', 0, 0]]);
  });
});

describe('calzadas (CarriagewayIndex)', () => {
  const ns = road([0, -50, 0, 50], { n: 'Norte-Sur' });
  const eo = road([-50, 0, 50, 0], { n: 'Este-Oeste' });
  const idx = new CarriagewayIndex([ns, eo, road([0, 30, 20, 30], { k: 'footway', n: null })], 0.5);

  it('sabe si un punto cae sobre una calzada (con margen)', () => {
    expect(idx.hits(4.4, 20)).toBe(true); // semiancho 4 + margen 0,5
    expect(idx.hits(4.6, 20)).toBe(false);
    expect(idx.hits(10, 30)).toBe(false); // las sendas no son calzada
  });

  it('en un cruce, la acera de una calle es la calzada de la otra', () => {
    // farola de la calle Norte-Sur a 6,4 m de su eje, justo en el cruce: cae en la Este-Oeste
    expect(idx.hits(6.4, 0)).toBe(true);
    // las marcas de la Norte-Sur se cortan en el cruce, pero no a lo largo de su propia calzada
    expect(idx.hits(0, 0, ns)).toBe(true);
    expect(idx.hits(0, 20, ns)).toBe(false);
  });

  it('una calle troceada en varias vías con el mismo nombre no se corta a sí misma', () => {
    const a = road([0, 0, 0, 40], { id: 1, n: 'Gran Vía' }), b = road([0, 40, 0, 80], { id: 2, n: 'Gran Vía' });
    const i2 = new CarriagewayIndex([a, b], 0.3);
    expect(i2.hits(0, 39, a)).toBe(false);
  });
});
