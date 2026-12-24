import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { euros, MAX_STARS, Progress, Wanted } from '../../../src/game';
import { buildHuman, gait, HEIGHT, weightsAt, type HumanStyle } from '../../../src/human';
import { buildNetworks, Graph } from '../../../src/network';
import { blockBody, Collider, nearestOnSpine } from '../../../src/physics';
import { Police } from '../../../src/police';
import { SpawnFinder } from '../../../src/spawn';
import type { City } from '../../../src/types';
import { PlayerCar } from '../../../src/vehicle';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

describe('búsqueda policial', () => {
  it('sube con los delitos, tiene tope y se pierde si no te ven', () => {
    const w = new Wanted();
    expect(w.commit(0.5)).toBe(false);
    expect(w.commit(0.5)).toBe(true);
    w.commit(50);
    expect(w.stars).toBe(MAX_STARS);
    for (let i = 0; i < 600; i++) w.update(0.1, true, false);
    expect(w.stars).toBe(MAX_STARS); // a la vista no baja
    for (let i = 0; i < 600; i++) w.update(0.1, false, false);
    expect(w.stars).toBe(0);
  });
  it('detienen a quien se queda parado junto a un policía, no a quien pasa de largo', () => {
    const w = new Wanted();
    w.commit(1);
    expect(w.update(1, true, true)).toBe(false);
    for (let i = 0; i < 10; i++) w.update(0.2, true, false);
    let caught = false;
    for (let i = 0; i < 40 && !caught; i++) caught = w.update(0.1, true, true);
    expect(caught).toBe(true);
    expect(w.stars).toBe(0);
  });
});

describe('dinero y ranas', () => {
  it('se guardan y sobreviven a datos estropeados', () => {
    const s = memory(), a = new Progress(s);
    a.earn(300);
    expect(a.findFrog('Catedral')).toBe(true);
    expect(a.findFrog('Catedral')).toBe(false);
    expect(a.pay(1000)).toBe(false);
    expect(a.pay(100)).toBe(true);
    const b = new Progress(s);
    expect([b.money, b.frogs.size]).toEqual([200, 1]);
    expect(b.fine(500)).toBe(200);
    s.setItem('salmantica.partida', '{"money":"mil","frogs":[1,null]}');
    expect(new Progress(s).money).toBe(0);
    s.setItem('salmantica.partida', 'no es json');
    expect(new Progress(s).frogs.size).toBe(0);
    expect(euros(1500)).toBe('1.500 €');
  });
});

describe('persona', () => {
  const styles: HumanStyle[] = [{ build: 'ancho', top: 'cazadora', bottom: 'pantalon', hair: 'corto', backpack: true }, { build: 'fino', top: 'abrigo', bottom: 'falda', hair: 'largo', scarf: true }];
  it('mide lo que una persona, pisa el suelo y todos sus vértices siguen a algún hueso', () => {
    for (const s of styles) {
      let lo = 9, hi = 0;
      for (const { garment, mesh } of buildHuman(s, 2.8)) for (let i = 0; i < mesh.pos.length; i += 3) {
        const [x, y, z] = mesh.pos.slice(i, i + 3);
        lo = Math.min(lo, y); hi = Math.max(hi, y);
        const w = weightsAt(x, y, z, garment);
        expect(w.reduce((t, q) => t + q[1], 0)).toBeCloseTo(1, 3);
        expect(w.every((q) => q[1] >= -1e-6)).toBe(true);
      }
      expect(Math.abs(lo)).toBeLessThan(0.02);
      expect(hi).toBeGreaterThan(HEIGHT - 0.02);
      expect(hi).toBeLessThan(HEIGHT + 0.06);
    }
  });
  it('de pie no baja la cadera y al dar una zancada sí', () => {
    expect(gait(1, 0).drop).toBeCloseTo(0);
    expect(gait(Math.PI / 2, 0.5).drop).toBeGreaterThan(0.03);
  });
});

describe('vehículos', () => {
  it('el autobús ocupa todo su largo y nadie a pie queda dentro', () => {
    const bus = { x: 0, z: 0, yaw: 0, v: 0, half: 6, wide: 1.27 }, p = { x: 0.3, z: 4.5 };
    expect(nearestOnSpine(p, bus).z).toBeCloseTo(4.5);
    blockBody(p, [bus]);
    expect(Math.abs(p.x)).toBeGreaterThan(1.5);
  });
  it('un choque fuerte estropea el coche, el taller lo arregla y averiado no tira', () => {
    const car = new PlayerCar(20), wall = new Collider([{ ax: -20, az: 30, bx: 20, bz: 30 }]);
    car.place(0, 0, 0, '#ffffff', 'compacto');
    const run = (n: number) => { for (let i = 0; i < n; i++) car.update(1 / 60, { throttle: 1, steer: 0, handbrake: false }, wall, []); };
    run(300);
    expect(car.health).toBeLessThan(90);
    car.repair('#112233');
    expect([car.health, car.model]).toEqual([100, 'compacto']);
    car.place(0, -500, 0);
    car.health = 0;
    run(120);
    expect(car.speed).toBeLessThan(0.1);
  });
});

describe('rutas', () => {
  it('busca el camino más corto respetando los sentidos', () => {
    const g = new Graph(), r = (o: number, ...p: number[]) => g.addRoad({ k: 'residential', w: 6, o, p } as never, true);
    r(1, 0, 0, 100, 0); r(0, 0, 0, 0, 50, 100, 50, 100, 0);
    const a = g.node(0, 0), b = g.node(100, 0);
    expect(g.route(a, b)).toEqual([a, b]);
    expect(g.route(b, a)).toHaveLength(4); // de vuelta hay que rodear
    expect(g.route(a, g.node(999, 999))).toEqual([]);
  });
});

const CITY = 'public/city/city.json', REAL = existsSync(CITY) && (JSON.parse(readFileSync(CITY, 'utf8')) as City).signals?.length;
describe.skipIf(!REAL)('policía en la ciudad real', () => {
  it('llega hasta quien busca y se retira cuando deja de buscarlo', () => {
    const city = JSON.parse(readFileSync(CITY, 'utf8')) as City, { drive, walk } = buildNetworks(city), finder = new SpawnFinder(city, walk, drive);
    const walls = city.buildings.filter((b) => !b.part).flatMap((b) => b.r.flatMap((_, i) => (i % 2 ? [] : [{ ax: b.r[i], az: b.r[i + 1], bx: b.r[(i + 2) % b.r.length], bz: b.r[(i + 3) % b.r.length] }])));
    const collider = new Collider(walls);
    let reached = 0;
    const spots = [[285, 14], [437, -380], [227, -497], [-165, -441], [-10, 698]];
    for (const [x, z] of spots) {
      const at = finder.forDrive(x, z)!, target = new THREE.Vector3(at.x, 0, at.z), police = new Police(drive, finder, 21);
      let best = Infinity;
      for (let i = 0; i < 60 * 30 && best > 10; i++) {
        police.update(1 / 30, 3, target, true, collider, () => []);
        for (const c of police.cars) best = Math.min(best, Math.hypot(c.pos.x - at.x, c.pos.z - at.z));
      }
      expect(police.cars.length).toBeGreaterThan(0);
      if (best <= 10) reached++;
    }
    expect(reached).toBeGreaterThanOrEqual(4);
  }, 60_000);
});

it('las estrellas avisan de cuándo te han perdido de vista', () => {
  const w = new Wanted();
  expect(w.hiding).toBe(false);
  w.commit(1);
  w.update(1, true, false);
  expect(w.hiding).toBe(false);
  w.update(1, false, false);
  expect(w.hiding).toBe(true);
  w.update(0.1, true, false);
  expect(w.hiding).toBe(false);
});
