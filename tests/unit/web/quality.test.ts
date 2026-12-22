import type * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { AdaptiveResolution } from '../../../src/quality';

afterEach(() => { vi.restoreAllMocks(); });

/** Simula `seconds` a `fps` fotogramas por segundo. */
function setup() {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const res = new AdaptiveResolution({ setPixelRatio() {} } as unknown as THREE.WebGLRenderer, 1);
  const run = (seconds: number, fps: number) => {
    for (let i = 0; i < seconds * fps; i++) { now += 1000 / fps; res.update(); }
  };
  return { res, run, sleep: (s: number) => { now += s * 1000; res.update(); } };
}

it('baja la resolución si el equipo no llega y la recupera cuando sobra', () => {
  const { res, run } = setup();
  run(10, 30);
  expect(res.scale).toBeLessThan(1);
  run(30, 60);
  expect(res.scale).toBe(1);
});

it('volver de otra pestaña no baja la resolución', () => {
  const { res, run, sleep } = setup();
  run(5, 60);
  sleep(60);
  run(5, 60);
  expect(res.scale).toBe(1);
});
