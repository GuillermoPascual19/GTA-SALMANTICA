import { describe, expect, it } from 'vitest';
import { groundY, minGroundOnRing, pitchAt, setTerrain, setWalkSurface, surfaceY, type TerrainFile } from '../../../src/terrain';

/** Rejilla 3×3 cada 10 m desde (0, 0): sube 1 m por cada 10 m hacia el este (x). */
function rampTerrain(): TerrainFile {
  const n = 3;
  const h = new Int16Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = i * 10; // decímetros
  const b64 = btoa(String.fromCharCode(...new Uint8Array(h.buffer)));
  return { meta: { attribution: 'prueba', baseElevation: 800 }, origin: [0, 0], step: 10, n, h: b64 };
}

describe('relieve (src/terrain.ts)', () => {
  it('sin relieve todo es plano', () => {
    expect(groundY(123, -45)).toBe(0);
  });

  it('interpola bilinealmente y prolonga el borde fuera de la rejilla', () => {
    setTerrain(rampTerrain());
    expect(groundY(0, 0)).toBeCloseTo(0);
    expect(groundY(5, 7)).toBeCloseTo(0.5);
    expect(groundY(20, 20)).toBeCloseTo(2, 3);
    expect(groundY(500, 0)).toBeCloseTo(2, 3);
    expect(groundY(-500, 0)).toBeCloseTo(0);
  });

  it('un edificio arranca en el punto más bajo de su huella', () => {
    setTerrain(rampTerrain());
    expect(minGroundOnRing([5, 0, 15, 0, 15, 10, 5, 10])).toBeCloseTo(0.5);
  });

  it('sobre un puente se pisa el tablero, no el cauce', () => {
    setTerrain(rampTerrain());
    setWalkSurface([{ p: [0, 10, 20, 10], w: 4, deck: [5, 7] }], 0.2);
    expect(surfaceY(10, 10)).toBeCloseTo(6.2);
    expect(surfaceY(10, 30)).toBeCloseTo(groundY(10, 30) + 0.2); // fuera del puente
    setWalkSurface([], 0);
  });

  it('el cabeceo es negativo (morro arriba) cuesta arriba', () => {
    setTerrain(rampTerrain());
    expect(pitchAt(10, 10, Math.PI / 2, 4)).toBeLessThan(0); // mirando a +x, que sube
    expect(pitchAt(10, 10, 0, 4)).toBeCloseTo(0); // mirando a +z, llano
  });
});
