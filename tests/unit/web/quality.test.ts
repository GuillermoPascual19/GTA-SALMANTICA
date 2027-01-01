import type * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { AdaptiveResolution, QUALITY, pickQuality, saveQuality } from '../../../src/quality';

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

it('si con la resolución no basta, recorta más cosas, y las devuelve cuando sobra', () => {
  const { res, run } = setup();
  run(5, 60);
  expect(res.strain).toBe(0);
  run(60, 20);
  expect(res.strain).toBe(2);
  run(120, 60);
  expect(res.strain).toBe(0);
});

it('el nivel sale de la dirección, del menú o del equipo, por ese orden', () => {
  const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } as unknown as Storage;
  const pc = { touch: false, cores: 8 };
  expect(pickQuality('', store, pc)).toEqual({ key: 'media', auto: true });
  expect(pickQuality('', store, { touch: true, cores: 8 }).key).toBe('movil');
  expect(pickQuality('', store, { touch: false, cores: 4 }).key).toBe('baja');
  saveQuality(store, 'alta');
  expect(pickQuality('', store, pc)).toEqual({ key: 'alta', auto: false });
  expect(pickQuality('?calidad=cine', store, pc).key).toBe('cine');
  expect(pickQuality('?calidad=constructor', store, pc).key).toBe('alta');
  saveQuality(store, 'auto');
  expect(pickQuality('', store, pc).auto).toBe(true);
});

it('cada nivel dibuja al menos lo que el anterior', () => {
  const list = Object.values(QUALITY);
  for (let i = 1; i < list.length; i++) for (const k of ['dpr', 'people', 'cars', 'parked', 'shadow', 'detail', 'view', 'keep'] as const) expect(list[i][k]).toBeGreaterThanOrEqual(list[i - 1][k]);
});
