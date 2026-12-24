import { describe, expect, it } from 'vitest';
import { trafficNodes } from '../../../scripts/traffic.mjs';

const project = (lat: number, lon: number) => [lon, lat];
const way = (id: number, nodes: number[], pts: number[][], highway = 'residential') => ({ type: 'way', id, nodes, tags: { highway }, geometry: pts.map(([lon, lat]) => ({ lat, lon })) });

describe('resaltos de OSM (scripts/traffic.mjs)', () => {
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
