import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { Traffic } from '../../../src/agents';
import { Input } from '../../../src/input';
import { CARS } from '../../../src/models';
import { buildNetworks } from '../../../src/network';
import { Collider, type Obstacle } from '../../../src/physics';
import { massOf, slide, strike, type Loose } from '../../../src/shove';
import type { City } from '../../../src/types';
import { PLAYER_HEFT, PlayerCar, type DriveInput } from '../../../src/vehicle';

const none = new Collider([]);
const at = (v = 0) => { const c = new PlayerCar(130 / 3.6); c.heft = PLAYER_HEFT; c.place(0, 0, 0); c.vel.set(0, 0, v); return c; };
const run = (c: PlayerCar, secs: number, i: Partial<DriveInput>, col = none, obs: () => Obstacle[] = () => [], each = () => {}) => {
  for (let t = 0; t < secs; t += 1 / 60) { c.update(1 / 60, { throttle: 0, steer: 0, handbrake: false, ...i }, col, obs()); each(); }
};
const body = (x: number, z: number, yaw = 0): Loose => ({ x, z, yaw, vx: 0, vz: 0, w: 0, half: 2, wide: 0.9, mass: 1, rest: 0 });
const asObstacle = (b: Loose): Obstacle => ({ ...b, v: 0, ref: b, push: (jx, jz, x, z) => strike(b, jx, jz, x, z) });

describe('conducción', () => {
  it('acelera como un turismo con brío y frena en unos 35 m', () => {
    const c = at();
    let t50 = 0, t100 = 0, t = 0;
    run(c, 12, { throttle: 1 }, none, undefined, () => { t += 1 / 60; if (!t50 && c.kmh >= 50) t50 = t; if (!t100 && c.kmh >= 100) t100 = t; });
    expect(t50).toBeGreaterThan(2);
    expect(t50).toBeLessThan(3);
    expect(t100).toBeGreaterThan(5.5);
    expect(t100).toBeLessThan(8);
    const b = at(100 / 3.6);
    run(b, 2.4, { throttle: -1 });
    expect(b.pos.z).toBeGreaterThan(30);
    expect(b.pos.z).toBeLessThan(40);
  });

  it('toma una esquina a 40 km/h sin derrapar, y a 90 la abre', () => {
    const c = at(11);
    let t = 0;
    while (Math.abs(c.yaw) < Math.PI / 2 && t < 5) { run(c, 1 / 60, { throttle: 0.3, steer: 1 }); t += 1 / 60; }
    expect(t).toBeLessThan(2.4);
    expect(Math.max(Math.abs(c.pos.x), Math.abs(c.pos.z))).toBeLessThan(18);
    expect(c.drift).toBeLessThan(0.1);
    const fast = at(25);
    run(fast, 1.5, { throttle: 0.3, steer: 1 });
    expect(Math.abs(fast.yaw)).toBeLessThan(0.9);
    expect(Math.abs(Math.atan2(fast.slip, fast.speed))).toBeLessThan(0.15); // de morro, sin trompo
  });

  it('con el freno de mano y sin gas se da la vuelta', () => {
    const c = at(16);
    run(c, 1.6, { steer: 1, handbrake: true });
    expect(Math.abs(c.yaw)).toBeGreaterThan(2.2);
    run(c, 2.5, { throttle: 1 });
    expect(c.speed).toBeGreaterThan(5); // y sale por donde vino
    expect(c.skid).toBeLessThan(0.3);
  });

  it('rozar una fachada no frena el coche en seco: se endereza y sigue', () => {
    const wall = new Collider([{ ax: 4, az: -50, bx: 4, bz: 300 }]);
    const c = at();
    c.place(0, 0, 0.3);
    c.vel.set(Math.sin(0.3) * 20, 0, Math.cos(0.3) * 20);
    run(c, 1.5, { throttle: 1 }, wall);
    expect(c.speed).toBeGreaterThan(16);
    expect(Math.abs(c.yaw)).toBeLessThan(0.15);
    expect(c.health).toBeGreaterThan(90);
  });
});

describe('embestir', () => {
  it('aparta un coche parado y sigue adelante', () => {
    const c = at(18), b = body(0.6, 9, Math.PI / 2);
    run(c, 1.2, { throttle: 1 }, none, () => [asObstacle(b)], () => slide(b, 1 / 60, null, []));
    expect(b.z).toBeGreaterThan(12);
    expect(c.kmh).toBeGreaterThan(25);
    for (let i = 0; i < 400; i++) slide(b, 1 / 60, null, []);
    expect(b.rest).toBeGreaterThan(1);
  });

  it('un autobús pesa mucho más que un utilitario', () => {
    expect(massOf(CARS.autobus)).toBeGreaterThan(5 * massOf(CARS.utilitario));
    const b = body(0, 0);
    strike(b, 5, 0, 0, 0);
    const heavy = { ...body(0, 0), mass: 8 };
    strike(heavy, 5, 0, 0, 0);
    expect(heavy.vx).toBeLessThan(b.vx / 5);
  });

  it('el golpe se transmite de un coche a otro y no atraviesa las fachadas', () => {
    const a = body(0, 0), b = body(0, 5), wall = new Collider([{ ax: -20, az: 14, bx: 20, bz: 14 }]);
    a.vz = 14;
    for (let i = 0; i < 240; i++) { slide(a, 1 / 60, wall, [asObstacle(b)]); slide(b, 1 / 60, wall, [asObstacle(a)]); }
    expect(b.z).toBeGreaterThan(6);
    expect(b.z).toBeLessThan(12.2);
    expect(a.z).toBeLessThan(b.z);
  });
});

describe('mando', () => {
  const press = (value: number) => ({ pressed: value > 0.1, value, touched: false });
  const pad = (axes: number[], held: Record<number, number>) => [{ connected: true, mapping: 'standard', axes, buttons: Array.from({ length: 17 }, (_, i) => press(held[i] ?? 0)) } as unknown as Gamepad];
  it('gatillos y palanca conducen; los botones avisan una vez', () => {
    const onKey = vi.fn(), input = new Input(Object.assign(new EventTarget(), { innerWidth: 800 }) as Window, new EventTarget() as HTMLElement, { onKey, onLook: vi.fn(), onZoom: vi.fn(), onFoot: () => true });
    input.poll(0.016, pad([1, 0, 0, 0], { 7: 0.8 }));
    expect(input.drive).toEqual({ steer: 1, throttle: 0.8 });
    input.poll(0.016, pad([0.05, 0, 0, 0], { 6: 1, 3: 1 }));
    input.poll(0.016, pad([0.05, 0, 0, 0], { 6: 1, 3: 1 }));
    expect(input.drive).toEqual({ steer: 0, throttle: -1 });
    expect(onKey.mock.calls).toEqual([['KeyF']]);
    input.poll(0.016, []);
    expect(input.drive.throttle).toBe(0);
  });
});

const CITY = 'public/city/city.json';
describe.skipIf(!existsSync(CITY))('tráfico embestido en la ciudad', () => {
  it('sale despedido, no atraviesa nada raro y la mayoría vuelve a su carril', () => {
    const { drive } = buildNetworks(JSON.parse(readFileSync(CITY, 'utf8')) as City), t = new Traffic(drive, 60);
    for (let i = 0; i < 300; i++) t.update(1 / 30);
    const hit = t.all.slice(0, 20), from = hit.map((c) => ({ x: c.x, z: c.z }));
    for (const c of hit) {
      const o = t.near(c.x, c.z, 1).find((q) => q.ref === c)!;
      o.push!(Math.cos(c.yaw) * 5 * o.mass!, -Math.sin(c.yaw) * 5 * o.mass!, c.x, c.z);
    }
    for (let i = 0; i < 30; i++) t.update(1 / 30);
    expect(hit.filter((c, i) => c.loose && Math.hypot(c.x - from[i].x, c.z - from[i].z) > 0.8).length).toBeGreaterThan(15);
    let jump = 0;
    for (let i = 0; i < 30 * 25; i++) {
      const before = hit.map((c) => ({ x: c.x, z: c.z }));
      t.update(1 / 30);
      hit.forEach((c, k) => { const d = Math.hypot(c.x - before[k].x, c.z - before[k].z); if (d < 40) jump = Math.max(jump, d); });
    }
    expect(hit.filter((c) => !c.loose).length).toBeGreaterThan(14);
    expect(jump).toBeLessThan(2.5);
    expect(t.all.every((c) => Number.isFinite(c.x + c.z + c.yaw))).toBe(true);
  });
});
