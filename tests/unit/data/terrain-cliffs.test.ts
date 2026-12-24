import { describe, expect, it } from 'vitest';
import { clearOfWays, cliffPatches, edgeHeight, flightsThrough, holdingWalls, levelFlights } from '../../../scripts/terrain-cliffs.mjs';
import { groundDetail, groundY, setTerrain, smoothUnderRoads } from '../../../src/terrain';

const n = 21, step = 8, o = -80;
/** Medidas cada 5 m (en metros enteros, como el WCS) de una función de altura. */
const survey = (f: (x: number, z: number) => number) => (x: number, z: number, r: number) => {
  const out: number[][] = [];
  for (let a = Math.ceil((x - r) / 5) * 5; a <= x + r; a += 5) for (let b = Math.ceil((z - r) / 5) * 5; b <= z + r; b += 5) {
    if (Math.hypot(a - x, b - z) <= r) out.push([a, b, Math.round(f(a, b))]);
  }
  return out;
};
/** La rejilla del juego: el cortado de z = 0 convertido en una rampa de 24 m. */
const soft = (hi: number, lo: number) => Float32Array.from({ length: n * n }, (_, k) => {
  const z = o + Math.floor(k / n) * step, t = Math.max(0, Math.min(1, (z + 12) / 24));
  return hi + (lo - hi) * t;
});
const b64 = (a: Int16Array | Int32Array | Uint8Array) => Buffer.from(a.buffer).toString('base64');
const load = (h: Float32Array, sets: { sub: number; cells: number[]; d: number[] }[] & { hold?: number[][] }) => setTerrain({
  meta: { attribution: 'IGN', baseElevation: 0 }, origin: [o, o], step, n, h: b64(Int16Array.from(h, (v) => Math.round(v * 10))),
  fine: sets.map((s) => ({ sub: s.sub, cells: b64(Int32Array.from(s.cells)), d: b64(Int16Array.from(s.d, (v) => Math.round(v * 100))) })),
  hold: { nodes: b64(Int32Array.from(sets.hold ?? [], (q) => q[0])), w: b64(Uint8Array.from(sets.hold ?? [], (q) => Math.round(q[1] * 255))) },
});

describe('cortados del relieve', () => {
  const pts = survey((_, z) => (z < 0 ? -2 : -16)), walls = [[-200, 0, 200, 0]], h = soft(-2, -16);

  it('una muralla separa los dos niveles: llano arriba hasta el borde y abajo desde el pie', () => {
    load(h, cliffPatches({ h, n, step, o, pts, walls }));
    expect(groundY(3, -10)).toBeCloseTo(-2, 0);
    expect(groundY(3, -1)).toBeCloseTo(-2, 0);
    expect(groundY(3, 1)).toBeCloseTo(-16, 0);
    expect(groundDetail(3, 0)).toBe(16);
    expect(groundDetail(3, 14)).toBe(4);
    expect(groundDetail(3, 60)).toBe(1);
  });

  it('sin saltos en el borde de lo corregido', () => {
    load(h, cliffPatches({ h, n, step, o, pts, walls }));
    for (let z = -60; z <= 60; z += 8) for (const x of [-40, 0, 33]) {
      if (Math.abs(z) < 8) continue;
      expect(Math.abs(groundY(x, z - 0.001) - groundY(x, z + 0.001))).toBeLessThan(0.05);
    }
  });

  it('una cuesta uniforme no se toca', () => {
    const slope = Float32Array.from({ length: n * n }, (_, k) => (o + Math.floor(k / n) * step) * 0.1);
    expect(cliffPatches({ h: slope, n, step, o, pts: survey((_, z) => z * 0.1), walls: [] }).every((s) => s.cells.length === 0)).toBe(true);
  });

  it('sin muralla dibujada, un corte grande tampoco se reparte', () => expect(edgeHeight(0, -4, pts, [])).toBeCloseTo(-2, 0));
});

describe('muros de contención', () => {
  const pts = survey((_, z) => (z < 0 ? 0 : -4)), h = soft(0, -4), line = [-60, 0, 60, 0];
  const holds = holdingWalls([line], pts, []);

  it('solo cuentan los que sostienen un desnivel, lejos de la muralla', () => {
    expect(holds.length).toBeGreaterThan(10);
    expect(holdingWalls([line], survey(() => 0), [])).toEqual([]);
    expect(holdingWalls([line], pts, [[-60, 10, 60, 10]])).toEqual([]);
  });

  it('la calle de arriba y la de abajo no se alisan juntas, y el escalón queda dentro del muro', () => {
    load(h, cliffPatches({ h, n, step, o, pts, walls: [], holds }));
    smoothUnderRoads([{ p: [-80, -7, 80, -7], w: 6 }, { p: [-80, 7, 80, 7], w: 6 }]);
    for (const x of [-20, 3, 17]) {
      expect(groundY(x, -7)).toBeCloseTo(0, 0);
      expect(groundY(x, -1)).toBeCloseTo(0, 0);
      expect(groundY(x, 0.5)).toBeCloseTo(-4, 0);
      expect(groundY(x, 7)).toBeCloseTo(-4, 0);
    }
  });

  it('una escalera sube por su hueco en rampa y a los lados sigue el escalón', () => {
    const stairs = flightsThrough([{ p: [0, 6, 0, 0], w: 2.6 }], holds, pts);
    expect(stairs).toHaveLength(1);
    const all = [...holds, stairs[0].close], flights = levelFlights(stairs, all, pts, []);
    load(h, cliffPatches({ h, n, step, o, pts, walls: [], holds: all, flights }));
    expect(groundY(0, 3)).toBeCloseTo(-2, 0);
    expect(groundY(5, 3)).toBeCloseTo(-4, 0);
  });

  it('si una calle atraviesa el escalón, ese trozo de muro no levanta bancal', () => {
    const left = clearOfWays(holds, [{ p: [0, -30, 0, 30] }], pts, []);
    expect(left.length).toBeLessThan(holds.length);
    expect(left.every((s: number[]) => Math.min(Math.abs(s[0]), Math.abs(s[2])) > 5)).toBe(true);
  });
});
