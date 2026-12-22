import { describe, expect, it } from 'vitest';
import { SpatialGrid } from '../../../src/spatialGrid';

describe('SpatialGrid', () => {
  it('apunta cada elemento en todas las celdas que toca, también en negativo', () => {
    const g = new SpatialGrid<string>(10);
    g.add(5, 5, -15, -5, 'a'); // esquinas en cualquier orden
    for (const [x, z] of [[5, 5], [-5, -5], [-15, 5], [-11, -1]]) expect(g.near(x, z)).toEqual(['a']);
    expect(g.near(15, 5)).toBeUndefined();
    expect(g.near(5, 15)).toBeUndefined();
  });

  it('addSegment añade el margen alrededor', () => {
    const g = new SpatialGrid<string>(10);
    const s = { ax: 5, az: 5, bx: 5, bz: 5 };
    g.addSegment(s, 'sin');
    g.addSegment(s, 'con', 6);
    expect(g.near(5, 5)).toEqual(['sin', 'con']);
    expect(g.near(12, 5)).toEqual(['con']);
    expect(g.near(-2, 5)).toEqual(['con']);
  });

  it('addRing usa la caja del anillo y at() busca por celda', () => {
    const g = new SpatialGrid<number>(10);
    g.addRing([0, 0, 25, 0, 25, 5], 1);
    expect(g.at(2, 0)).toEqual([1]);
    expect(g.at(3, 0)).toBeUndefined();
  });
});
