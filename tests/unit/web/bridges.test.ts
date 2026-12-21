import { afterEach, describe, expect, it } from 'vitest';
import { BRIDGE_RAMP, bridgeDecks, densify } from '../../../src/bridges';
import { Collider } from '../../../src/physics';
import { Player } from '../../../src/player';
import { PlayerCar } from '../../../src/vehicle';
import { bridgeRails, groundY, setTerrain, setWalkSurface, type TerrainFile } from '../../../src/terrain';
import type { Road } from '../../../src/types';

/** Rejilla n×n cada `step` m con la altura que diga `f(x, z)`. */
function terrain(f: (x: number, z: number) => number, n = 61, step = 5, x0 = -150, z0 = -150): TerrainFile {
  const h = new Int16Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = Math.round(f(x0 + i * step, z0 + j * step) * 10);
  let bin = '';
  for (const b of new Uint8Array(h.buffer)) bin += String.fromCharCode(b);
  return { meta: { attribution: 'prueba', baseElevation: 800 }, origin: [x0, z0], step, n, h: btoa(bin) };
}

/** Un río de 60 m de ancho a lo largo de z: el cauce baja 4 m entre x = -30 y x = 30. */
const river = () => setTerrain(terrain((x) => (Math.abs(x) < 30 ? -4 : 0)));

const road = (p: number[], b: 0 | 1 = 1, w = 4): Road => ({ id: 0, n: null, k: 'footway', w, o: 0, b, tu: 0, l: 0, p });

/** Igual que buildCity: tableros a la superficie transitable y pretiles al colisionador. */
function build(roads: Road[], lift = 0.9) {
  const decks = bridgeDecks(roads, lift);
  setWalkSurface([...decks].map(([r, d]) => ({ p: d.p, w: r.w, deck: d.deck })), 0);
  return { decks, collider: new Collider([...bridgeRails()]) };
}

afterEach(() => setWalkSurface([], 0));

describe('tablero de los puentes', () => {
  it('añade vértices sin mover los originales', () => {
    const p = densify([0, 0, 10, 0, 10, 1], 3);
    expect(p.slice(0, 2)).toEqual([0, 0]);
    expect(p.slice(-2)).toEqual([10, 1]);
    for (let i = 2; i < p.length; i += 2) expect(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])).toBeLessThanOrEqual(3 + 1e-9);
  });

  it('arranca a ras de la calle en los estribos y sube en rampa', () => {
    river();
    const r = road([-40, 0, 40, 0]);
    const { deck, p } = bridgeDecks([r], 0.9).get(r)!;
    expect(deck[0]).toBeCloseTo(groundY(-40, 0));
    expect(deck.at(-1)).toBeCloseTo(groundY(40, 0));
    const mid = deck[Math.floor(deck.length / 2)];
    expect(mid).toBeCloseTo(0.9); // no baja al cauce (-4)
    // la rampa: en BRIDGE_RAMP m ya está arriba, y nunca sube más de un 15 %
    for (let i = 1; i < deck.length; i++) {
      const run = Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      expect(Math.abs(deck[i] - deck[i - 1]) / run).toBeLessThan(0.15);
    }
    const iRamp = p.findIndex((_v, i) => i % 2 === 0 && p[i] >= -40 + BRIDGE_RAMP) / 2;
    expect(deck[iRamp]).toBeCloseTo(0.9);
  });

  it('un puente troceado en varias vías no se hunde en la junta del medio del río', () => {
    river();
    const a = road([-40, 0, 0, 0]), b = road([0, 0, 40, 0]);
    const decks = bridgeDecks([a, b], 0.9);
    // la junta (x = 0) cae sobre el cauce: antes cada trozo iba de su estribo al cauce
    expect(decks.get(a)!.deck.at(-1)).toBeCloseTo(0.9);
    expect(decks.get(b)!.deck[0]).toBeCloseTo(0.9);
  });

  it('interpola entre estribos a distinta altura', () => {
    setTerrain(terrain((x) => (x < -30 ? 2 : x > 30 ? 6 : -4)));
    const r = road([-40, 0, 40, 0]);
    const { deck, p } = bridgeDecks([r], 0.9).get(r)!;
    const i0 = p.findIndex((_v, i) => i % 2 === 0 && p[i] >= 0) / 2;
    expect(deck[i0]).toBeCloseTo(4 + 0.9, 0);
  });
});

describe('tablero medido con el LiDAR (dk)', () => {
  it('toma la altura medida y llega a ella en rampa sin pasar del 12 %', () => {
    river();
    const r = { ...road([-40, 0, 40, 0]), dk: [0, 2, 3, 3, 3, 3, 3, 2, 0] }; // 3 m sobre la calle en el centro
    const { deck, p } = bridgeDecks([r], 0.9).get(r)!;
    expect(deck[0]).toBeCloseTo(0);
    expect(deck.at(-1)).toBeCloseTo(0);
    const i0 = p.findIndex((_v, i) => i % 2 === 0 && p[i] >= 0) / 2;
    expect(deck[i0]).toBeCloseTo(3, 1);
    for (let i = 1; i < deck.length; i++) {
      const run = Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      expect(Math.abs(deck[i] - deck[i - 1]) / run).toBeLessThan(0.13);
    }
  });

  it('sin relieve se ignora la medida (iría referida a la Plaza Mayor)', () => {
    river();
    const r = { ...road([-40, 0, 40, 0]), dk: [-30, -25, -25, -30] };
    const { deck } = bridgeDecks([r], 0.9, false).get(r)!;
    expect(deck[Math.floor(deck.length / 2)]).toBeCloseTo(0.9);
  });
});

describe('cruzar el río por el puente', () => {
  it('el personaje sube al tablero desde la calle y cruza por encima, no por el cauce', () => {
    river();
    const { collider } = build([road([-40, 0, 40, 0])]);
    const p = new Player();
    p.place(-60, 0);
    let lowest = Infinity;
    // camina hacia +x: la cámara mira a +x (yaw = -π/2) y se pulsa adelante
    for (let i = 0; i < 60 * 30 && p.pos.x < 50; i++) {
      p.update(1 / 60, { x: 0, z: -1, run: true }, -Math.PI / 2, collider);
      if (Math.abs(p.pos.x) < 30) lowest = Math.min(lowest, p.pos.y);
    }
    expect(p.pos.x).toBeGreaterThan(50); // llega a la otra orilla
    expect(lowest).toBeGreaterThan(0.5); // sobre el río va por el tablero (el cauce está a -4)
    expect(p.pos.y).toBeCloseTo(0, 1);
  });

  it('el coche también entra al puente y cruza por encima', () => {
    river();
    const r = road([-40, 0, 40, 0], 1, 8);
    const { collider } = build([r]);
    const car = new PlayerCar(60 / 3.6);
    car.place(-70, 0, Math.PI / 2); // mirando a +x
    let lowest = Infinity;
    for (let t = 0; t < 15 && car.pos.x < 50; t += 1 / 60) {
      car.update(1 / 60, { throttle: 0.6, steer: 0, handbrake: false }, collider, []);
      if (Math.abs(car.pos.x) < 30) lowest = Math.min(lowest, car.pos.y);
    }
    expect(car.pos.x).toBeGreaterThan(50);
    expect(lowest).toBeGreaterThan(0.5);
  });

  it('los pretiles no dejan bajar al río desde el tablero', () => {
    river();
    const { collider } = build([road([-40, 0, 40, 0])]);
    const p = new Player();
    p.place(0, 0);
    // camina hacia -z (de lado, contra el pretil)
    for (let i = 0; i < 240; i++) p.update(1 / 60, { x: 0, z: -1, run: true }, 0, collider);
    expect(Math.abs(p.pos.z)).toBeLessThan(2.3);
    expect(p.pos.y).toBeCloseTo(0.9, 1);
  });
});
