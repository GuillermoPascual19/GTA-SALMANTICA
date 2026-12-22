import { describe, expect, it } from 'vitest';
import { buildNetworks, Graph } from '../../../src/network';
import type { City, Road } from '../../../src/types';
import fixture from '../../fixtures/city.json';

const road = (p: number[], extra: Partial<Road> = {}): Road => ({
  id: 1, n: null, k: 'residential', w: 7, o: 0, b: 0, tu: 0, l: 0, p, ...extra,
});

describe('Graph (src/network.ts)', () => {
  it('une los tramos que comparten coordenadas', () => {
    const g = new Graph();
    g.addRoad(road([0, 0, 10, 0]), false);
    g.addRoad(road([10, 0, 10, 10]), false);
    expect(g.nodes).toHaveLength(3);
    expect(g.out[1]).toHaveLength(2);
  });

  it('respeta los sentidos únicos en la red dirigida', () => {
    const fwd = new Graph();
    fwd.addRoad(road([0, 0, 10, 0], { o: 1 }), true);
    expect(fwd.out[0].map((e) => e.to)).toEqual([1]);
    expect(fwd.out[1]).toHaveLength(0);
    expect(fwd.out[0][0].oneway).toBe(true);

    const back = new Graph();
    back.addRoad(road([0, 0, 10, 0], { o: -1 }), true);
    expect(back.out[0]).toHaveLength(0);
    expect(back.out[1].map((e) => e.to)).toEqual([0]);
  });

  it('en la red peatonal (no dirigida) se puede ir en los dos sentidos', () => {
    const g = new Graph();
    g.addRoad(road([0, 0, 10, 0], { o: 1 }), false);
    expect(g.out[0]).toHaveLength(1);
    expect(g.out[1]).toHaveLength(1);
    expect(g.out[0][0].oneway).toBe(false);
  });

  it('ignora puntos repetidos y calcula la longitud', () => {
    const g = new Graph();
    g.addRoad(road([0, 0, 0, 0, 3, 4]), false);
    expect(g.nodes).toHaveLength(2);
    expect(g.out[0][0].len).toBe(5);
  });

  it('next evita el cambio de sentido si hay alternativa', () => {
    const g = new Graph();
    g.addRoad(road([0, 0, 10, 0, 20, 0]), false);
    const e = g.out[0][0];
    for (const rnd of [0, 0.3, 0.6, 0.99]) expect(g.next(e, rnd)!.to).toBe(2);
  });

  it('next da media vuelta en un callejón sin salida', () => {
    const g = new Graph();
    g.addRoad(road([0, 0, 10, 0]), false);
    expect(g.next(g.out[0][0], 0.5)!.to).toBe(0);
  });

  it('randomEdges descarta tramos cortos y es reproducible con la misma semilla', () => {
    const g = new Graph();
    g.addRoad(road([0, 0, 2, 0]), false); // 2 m: demasiado corto
    g.addRoad(road([100, 0, 200, 0]), false);
    const seeded = () => { let s = 7; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
    const a = g.randomEdges(20, seeded());
    const b = g.randomEdges(20, seeded());
    expect(a).toHaveLength(20);
    expect(a.every((e) => e.len === 100)).toBe(true);
    expect(a).toEqual(b);
    expect(new Graph().randomEdges(5, Math.random)).toEqual([]);
  });
});

describe('buildNetworks', () => {
  it('separa coches y peatones según el tipo de vía', () => {
    const city = {
      ...(fixture as unknown as City),
      roads: [
        road([0, 0, 50, 0], { k: 'primary' }),
        road([0, 10, 50, 10], { k: 'service' }),
        road([0, 20, 50, 20], { k: 'footway' }),
        road([0, 30, 50, 30], { k: 'primary', tu: 1 }),
      ],
    };
    const { drive, walk } = buildNetworks(city);
    const zs = (g: Graph) => [...new Set(g.nodes.map((n) => n.z))].sort((a, b) => a - b);
    expect(zs(drive)).toEqual([0]); // ni servicio, ni acera, ni túnel
    expect(zs(walk)).toEqual([0, 20]); // las calles con acera y las peatonales
  });

  it('la ciudad de prueba produce redes conectadas y sin coordenadas inválidas', () => {
    const { drive, walk } = buildNetworks(fixture as unknown as City);
    expect(drive.nodes.length).toBeGreaterThan(50);
    expect(walk.nodes.length).toBeGreaterThanOrEqual(drive.nodes.length);
    for (const g of [drive, walk]) {
      for (const n of g.nodes) expect(Number.isFinite(n.x) && Number.isFinite(n.z)).toBe(true);
      for (const e of g.out.flat()) expect(e.len).toBeGreaterThan(0);
    }
  });
});

describe('Graph.nearestEdge', () => {
  it('encuentra la arista más cercana, el punto en ella y el lado', () => {
    const g = new Graph();
    g.addRoad(road([0, 0, 100, 0]), false);
    g.addRoad(road([0, 50, 100, 50]), false);
    const n = g.nearestEdge(30, 4)!;
    const a = g.nodes[n.e.from], b = g.nodes[n.e.to];
    expect(a.z).toBe(0);
    expect(b.z).toBe(0);
    // `t` y `side` reconstruyen el punto con la misma convención que usan los peatones
    const dx = (b.x - a.x) / n.e.len, dz = (b.z - a.z) / n.e.len;
    expect(a.x + dx * n.t - dz * n.side).toBeCloseTo(30);
    expect(a.z + dz * n.t + dx * n.side).toBeCloseTo(4);
    expect(new Graph().nearestEdge(0, 0)).toBeNull();
  });
});
