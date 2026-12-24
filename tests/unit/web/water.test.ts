import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Collider } from '../../../src/physics';
import { Player } from '../../../src/player';
import { bridgeRails, groundY, setWalkSurface, surfaceAt, waterLevel } from '../../../src/terrain';
import type { Poly } from '../../../src/types';
import { PlayerCar } from '../../../src/vehicle';
import { currentAt, setWater, waterDepth } from '../../../src/water';

const rect = (x0: number, z0: number, x1: number, z1: number, holes: Poly['holes'] = []): Poly => ({ r: [x0, z0, x1, z0, x1, z1, x0, z1], holes });
// río de 60 m de ancho (z de 20 a 80) partido en dos polígonos, con una isla, que corre hacia el oeste
const RIVER = [rect(-500, 20, 0, 80), rect(0, 20, 500, 80, [[100, 40, 120, 40, 120, 60, 100, 60]])];
const none = new Collider([]);
const drive = (c: PlayerCar, secs: number, throttle = 0, col = none, each = () => {}) => {
  for (let t = 0; t < secs; t += 1 / 60) { c.update(1 / 60, { throttle, steer: 0, handbrake: false }, col, []); each(); }
};

beforeEach(() => setWater(RIVER, [{ p: [500, 50, -500, 50] }], 600));
afterEach(() => { setWater([], [], 0); setWalkSurface([], 0); });

describe('dónde hay agua', () => {
  it('el fondo baja desde la orilla, también junto a las islas, y no hay escalón entre polígonos vecinos', () => {
    expect(waterDepth(-50, 19)).toBe(0);
    expect(waterDepth(-50, 20.3)).toBe(0);
    expect(waterDepth(-50, 23)).toBeCloseTo(1.125);
    expect(waterDepth(-50, 50)).toBe(3.4);
    expect(waterDepth(0.2, 50)).toBe(3.4);
    expect(waterDepth(110, 50)).toBe(0); // la isla
    expect(waterDepth(110, 62)).toBeLessThan(1);
  });

  it('las fuentes son suelo firme y los estanques cubren poco', () => {
    setWater([rect(0, 0, 10, 10), rect(100, 0, 140, 40)], [], 600);
    expect(waterDepth(5, 5)).toBe(0);
    expect(waterDepth(120, 20)).toBe(0.9);
  });

  it('la corriente sigue el sentido del río', () => {
    expect(currentAt(-50, 50, { x: 0, z: 0 })).toEqual({ x: -0.5, z: 0 });
    expect(currentAt(-50, 0, { x: 0, z: 0 })).toEqual({ x: 0, z: 0 });
  });
});

describe('el coche en el agua', () => {
  it('frena, flota, se hunde y vuelve a la orilla de espaldas al agua', () => {
    const c = new PlayerCar(130 / 3.6);
    c.place(-50, -20, 0);
    c.vel.set(0, 0, 25);
    let floated = false, far = 0;
    drive(c, 3.4, 1, none, () => { if (c.wet > 0.4 && c.wet < 1 && !c.grounded) floated = true; });
    expect(floated).toBe(true);
    expect(c.stalled).toBe(true);
    expect(c.speed).toBeLessThan(5);
    drive(c, 4, 1, none, () => { far = Math.max(far, c.pos.z); });
    expect(c.drowned).toBe(true);
    expect(c.pos.y).toBeLessThan(-1.8); // del todo bajo el agua
    expect(far).toBeLessThan(55); // a 90 km/h ni siquiera cruza
    c.rescue();
    expect(waterDepth(c.pos.x, c.pos.z)).toBe(0);
    expect(c.pos.z).toBeGreaterThan(5);
    expect(Math.cos(c.yaw)).toBeCloseTo(-1, 1);
    expect(c.health).toBeLessThan(100);
    expect(c.health).toBeGreaterThan(0);
    expect(c.drowned).toBe(false);
    drive(c, 2, 1);
    expect(c.pos.z).toBeLessThan(5); // y arranca
  });

  it('ni a toda velocidad se cruza el río', () => {
    const c = new PlayerCar(200 / 3.6);
    c.place(-50, 0, 0);
    c.vel.set(0, 0, 45);
    while (!c.drowned) drive(c, 1 / 60, 1);
    expect(c.pos.z).toBeLessThan(75);
  });

  it('de un vado de un palmo se sale marcha atrás', () => {
    const c = new PlayerCar(130 / 3.6);
    c.place(-50, 21.2, 0);
    drive(c, 2.2, -1);
    expect(c.wet).toBe(0);
    expect(c.pos.z).toBeLessThan(20);
  });

  it('por el puente se cruza en seco', () => {
    setWalkSurface([{ p: [-50, 0, -50, 100], w: 8, deck: [0, 0] }, { p: [50, 0, 50, 100], w: 8, deck: [6, 6] }], 0.1, 0.03);
    const col = new Collider([...bridgeRails()]);
    for (const x of [-50, 50]) { // uno a ras de agua y otro alto
      const c = new PlayerCar(130 / 3.6);
      c.place(x, 5, 0);
      drive(c, 12, 0.6, col, () => { if (c.pos.z < 95) { expect(c.wet).toBe(0); expect(c.grounded).toBe(true); } });
      expect(c.pos.z).toBeGreaterThan(95);
    }
  });
});

describe('a pie en el agua', () => {
  const walk = (p: Player, secs: number, z: number, o: { run?: boolean; jump?: boolean } = {}) => {
    for (let t = 0; t < secs; t += 1 / 60) p.update(1 / 60, { x: 0, z, run: false, ...o }, Math.PI, none); // cámara mirando a +z
  };

  it('nada con la cabeza fuera, despacio, sin saltar, y sale por su pie', () => {
    const p = new Player();
    p.place(-50, 15);
    walk(p, 12, -1);
    expect(p.swimming).toBe(true);
    expect(waterLevel(p.pos.x, p.pos.z) - p.pos.y).toBeCloseTo(1.3, 1);
    expect(p.speed).toBeLessThan(1.6);
    const y = p.pos.y;
    walk(p, 0.3, 0, { jump: true });
    expect(p.pos.y).toBeCloseTo(y, 1);
    walk(p, 25, 1);
    expect(p.swimming).toBe(false);
    expect(p.grounded).toBe(true);
    expect(p.pos.y).toBeCloseTo(groundY(p.pos.x, p.pos.z));
  });

  it('al caer de un puente vuelve a la superficie', () => {
    const p = new Player();
    p.place(-50, 50, 8);
    p.grounded = false;
    walk(p, 6, 0);
    expect(p.swimming).toBe(true);
    expect(p.pos.y).toBeCloseTo(-1.3, 1);
    expect(p.pos.y).toBeGreaterThan(surfaceAt(p.pos.x, p.pos.z));
  });
});
