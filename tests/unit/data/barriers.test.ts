import { describe, expect, it } from 'vitest';
import { cutBarriers, readBarriers } from '../../../scripts/barriers.mjs';

const wall = { p: [0, 0, 40, 0], k: 'r' };
const spans = (o: object) => cutBarriers({ walls: [wall], roads: [], ...o }).map((w: { p: number[] }) => [w.p[0], w.p[w.p.length - 2]]);

describe('muros', () => {
  it('sin nada que lo cruce, el muro queda entero y sin puntos de más', () => {
    expect(cutBarriers({ walls: [wall], roads: [] })).toEqual([wall]);
  });

  it('deja hueco del ancho de la escalera que lo cruza, y también si solo llega hasta él', () => {
    for (const z of [8, 0]) {
      const [a, b] = spans({ roads: [{ p: [20, -8, 20, z], w: 2.6, k: 'steps' }] });
      expect(a[1]).toBeGreaterThan(17.4);
      expect(a[1]).toBeLessThan(18.6);
      expect(b[0]).toBeGreaterThan(21.4);
      expect(b[0]).toBeLessThan(22.6);
    }
  });

  it('quita la tapia pegada a una fachada, pero no el muro de contención ni la tapia que sale de ella', () => {
    const rings = [[10, 0.3, 20, 0.3, 20, 9, 10, 9]];
    const fence = (p: number[]) => cutBarriers({ walls: [{ p, k: 'w' }], roads: [], ...({ rings } as object) }).map((w: { p: number[] }) => w.p);
    const [a, b] = fence([0, 0, 40, 0]);
    expect(a[2]).toBeGreaterThan(9);
    expect(a[2]).toBeLessThan(10.1);
    expect(b[0]).toBeGreaterThan(19.9);
    expect(b[0]).toBeLessThan(21);
    expect(fence([15, 0, 15, -10])).toEqual([[15, 0, 15, -10]]);
    expect(spans({ rings })).toEqual([[0, 40]]);
  });

  it('un paseo pegado al muro no lo abre, una calzada encima sí, y un túnel no', () => {
    expect(spans({ roads: [{ p: [0, 1, 40, 1], w: 2.6, k: 'footway' }] })).toEqual([[0, 40]]);
    expect(spans({ roads: [{ p: [0, 1, 40, 1], w: 7, k: 'residential' }] })).toEqual([]);
    expect(spans({ roads: [{ p: [20, -8, 20, 8], w: 7, k: 'residential', tu: 1 }] })).toEqual([[0, 40]]);
  });

  it('abre en las puertas y quita lo que cae dentro de un edificio o fuera de la zona', () => {
    expect(spans({ gates: [[10, 0]] })).toHaveLength(2);
    expect(spans({ rings: [[20, -5, 50, -5, 50, 5, 20, 5]] })).toEqual([[0, 20]]);
    expect(spans({ limit: 30 })).toEqual([[0, 30]]);
  });

  it('lee de OSM contención, tapias y puertas, y nada más', () => {
    const geometry = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }];
    const r = readBarriers([
      { type: 'way', tags: { barrier: 'retaining_wall' }, geometry }, { type: 'way', tags: { barrier: 'wall', height: '2.5 m' }, geometry },
      { type: 'way', tags: { barrier: 'fence' }, geometry }, { type: 'node', tags: { barrier: 'gate' }, lat: 1, lon: 2 }, { type: 'node', tags: { barrier: 'kerb' }, lat: 1, lon: 2 },
    ], (lat: number, lon: number) => [lon, lat]);
    expect(r.walls).toEqual([{ p: [0, 0, 1, 0], k: 'r' }, { p: [0, 0, 1, 0], k: 'w', h: 2.5 }]);
    expect(r.gates).toEqual([[2, 1]]);
  });
});

it('completa la altura por vía sin sustituir la altura explícita de OSM', () => {
  const way = { type: 'way', id: 8, geometry: [{ lat: 1, lon: 2 }, { lat: 1, lon: 3 }], tags: { barrier: 'retaining_wall' } };
  const { walls } = readBarriers([way, { ...way, id: 9, tags: { ...way.tags, height: '3' } }, { ...way, id: 10 }],
    (x: number, z: number) => [x, z], { 8: 7, 9: 7 });
  expect(walls.map((w) => w.h)).toEqual([7, 3, undefined]);
});

it('somete los tramos complementarios al mismo corte de accesos que los de OSM', () => {
  const extra = [{ p: [0, 0, 10, 0], k: 'w', h: 3 }];
  const { walls } = readBarriers([], (x: number, z: number) => [x, z], {}, extra);
  const runs = cutBarriers({ walls, gates: [[5, 0]], roads: [] });
  expect(runs).toHaveLength(2);
  expect(runs[0].p[2]).toBeLessThan(5);
  expect(runs[1].p[0]).toBeGreaterThan(5);
});
