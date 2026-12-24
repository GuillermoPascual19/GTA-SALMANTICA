import { describe, expect, it } from 'vitest';
import { Pigeons } from '../../../src/pigeons';

describe('palomas', () => {
  const flock = () => { let k = 0; return new Pigeons([[0, 0]], () => true, () => ((k = (k * 16807 + 11) % 2147483647) / 2147483647)); };
  it('ignoran a quien pasea y echan a volar si alguien llega corriendo; luego vuelven', () => {
    const p = flock(), step = (secs: number, v: number, x: number) => { let n = 0; for (let t = 0; t < secs; t += 1 / 60) n += p.update(1 / 60, { x: 0, z: 0 }, [{ x, z: 0, v }]); return n; };
    expect(p.flocks[0].birds.length).toBe(14);
    expect(step(3, 1.5, 3)).toBe(0);
    expect(step(3, 6, 3)).toBe(1);
    expect(Math.min(...p.flocks[0].birds.map((b) => b.y))).toBeGreaterThan(5);
    step(25, 0, 60);
    expect(Math.max(...p.flocks[0].birds.map((b) => b.y))).toBeLessThan(0.6);
  });
});
