import * as THREE from 'three';
import { expect, it } from 'vitest';
import { lit } from '../../../src/light';
import { CELL, skyMap } from '../../../src/skylight';
import type { Block } from '../../../src/sight';

const house = (x0: number, z0: number, x1: number, z1: number, top: number): Block => ({ r: [x0, z0, x1, z0, x1, z1, x0, z1], holes: [], top });
const at = (m: ReturnType<typeof skyMap>, x: number, z: number, k = 0) => m.data[(Math.floor((z + m.half) / CELL) * m.n + Math.floor((x + m.half) / CELL)) * 4 + k] / 255;

it('a una calle estrecha llega menos cielo que a una plaza', () => {
  // calle de 6 m entre dos manzanas de 16 m de alto, y campo abierto lejos
  const m = skyMap([house(-60, 3, 60, 40, 16), house(-60, -40, 60, -3, 16)], 200, () => 0);
  expect(at(m, 0, 0)).toBeLessThan(0.45);
  expect(at(m, 120, 120)).toBeGreaterThan(0.97);
  expect(at(m, 100, 0)).toBeGreaterThan(at(m, 0, 0) + 0.3);
  expect(at(m, 0, 0, 1) * 40).toBeCloseTo(16, 0); // alto de los tejados de alrededor
});

it('la altura del terreno no cuenta como edificio', () => {
  const m = skyMap([house(-60, 3, 60, 40, 46), house(-60, -40, 60, -3, 46)], 200, () => 30);
  expect(at(m, 0, 0)).toBeCloseTo(at(skyMap([house(-60, 3, 60, 40, 16), house(-60, -40, 60, -3, 16)], 200, () => 0), 0, 0), 1);
});

it('todos los materiales mates comparten la misma luz', () => {
  const a = { uniforms: {} as Record<string, THREE.IUniform> }, b = { uniforms: {} as Record<string, THREE.IUniform> };
  lit(a);
  new THREE.MeshLambertMaterial().onBeforeCompile(b as never, null as never);
  expect(a.uniforms.skyMap).toBeDefined();
  expect(b.uniforms.skyMap).toBe(a.uniforms.skyMap);
});
