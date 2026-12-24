import { describe, expect, it } from 'vitest';
import { trafficNodes } from '../../../scripts/traffic.mjs';
import { signalPost } from '../../../src/signals';

const N: Record<number, [number, number]> = { 1: [0, 10], 2: [10, 0], 3: [0, -10], 4: [-10, 0], 5: [0, 60], 6: [60, 0], 7: [0, 12] };
const way = (id: number, nodes: number[], tags = {}) => ({ type: 'way', id, nodes, tags: { highway: 'residential', ...tags }, geometry: nodes.map((n) => ({ lat: N[n][1], lon: N[n][0] })) });
const ring = way(1, [1, 2, 3, 4, 1], { junction: 'roundabout' });
const make = (extra: object[], o: Record<number, number> = {}) =>
  trafficNodes([ring, ...extra], (lat: number, lon: number) => [lon, lat], new Map([[1, { w: 6, o: 1 }], ...[2, 3].map((i) => [i, { w: 5, o: o[i] ?? 0 }])] as never));

describe('cedas de las glorietas', () => {
  it('pone uno en cada entrada, antes del anillo y mirando hacia él', () => {
    const { yields } = make([way(2, [5, 7, 1])]);
    expect(yields).toHaveLength(1); // el nodo que cierra el anillo no lo duplica
    expect(yields[0]).toMatchObject({ p: [0, 13.8], w: 5, o: 0 });
    expect(yields[0].d[1]).toBe(-1);
  });
  it('no lo pone en las salidas ni donde ya hay semáforo', () => {
    expect(make([way(2, [2, 6])], { 2: 1 }).yields).toHaveLength(0);
    const light = { type: 'node', id: 7, lat: 12, lon: 0, tags: { highway: 'traffic_signals', 'traffic_signals:direction': 'forward' } };
    const t = make([way(2, [5, 7, 1]), light]);
    expect([t.signals.length, t.yields.length]).toEqual([1, 0]);
  });
});

describe('postes de los semáforos', () => {
  const s = { p: [0, 0] as [number, number], d: [0, 1] as [number, number], w: 6 };
  it('va a la derecha, y si no cabe, a la izquierda', () => {
    expect(signalPost(s, () => true)).toMatchObject({ side: 1, x: -3.55, z: 0 });
    expect(signalPost(s, (x) => x > 0)).toMatchObject({ side: -1 });
  });
  it('retrocede hasta la acera si la línea cae entre calzadas', () => {
    expect(signalPost(s, (_x, z) => z < -5)!.z).toBe(-6);
  });
});

describe('resaltos de OSM (scripts/traffic.mjs)', () => {
  const project = (lat: number, lon: number) => [lon, lat];
  const way = (id: number, nodes: number[], pts: number[][], highway = 'residential') => ({ type: 'way', id, nodes, tags: { highway }, geometry: pts.map(([lon, lat]) => ({ lat, lon })) });

  it('convierte traffic_calming en resaltos con su dirección y su ancho, una vez por nodo', () => {
    const els = [
      way(1, [10, 11, 12], [[0, 0], [20, 0], [40, 0]]), way(2, [12, 13], [[40, 0], [40, 30]], 'service'),
      { type: 'node', id: 11, lat: 0, lon: 20, tags: { highway: 'crossing', traffic_calming: 'table' } },
      { type: 'node', id: 12, lat: 0, lon: 40, tags: { traffic_calming: 'bump' } },
      { type: 'node', id: 13, lat: 30, lon: 40, tags: { traffic_calming: 'island' } },
    ];
    const { humps, crossings } = trafficNodes(els, project, new Map([[1, { w: 7, o: 0 }], [2, { w: 4, o: 0 }]]));
    expect(humps).toEqual([{ p: [20, 0], u: [1, 0], w: 7, k: 'paso' }, { p: [40, 0], u: [1, 0], w: 7, k: 'lomo' }]);
    expect(crossings).toHaveLength(1);
  });
});
