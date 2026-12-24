import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Traffic } from '../../../src/agents';
import { laneLayout, laneOffsets } from '../../../src/lanes';
import { CARS, CAR_MODELS, carGeometry, pickCar } from '../../../src/models';
import { buildNetworks, Graph } from '../../../src/network';
import { lightAt } from '../../../src/signals';
import type { City } from '../../../src/types';

// la CI de los tests no descarga la ciudad, y la de prueba no tiene semáforos
const CITY = 'public/city/city.json', REAL = existsSync(CITY) && (JSON.parse(readFileSync(CITY, 'utf8')) as City).signals?.length;
const road = (o: object) => ({ k: 'secondary', w: 7, p: [0, 0, 200, 0], ...o }) as never;
const run = (t: Traffic, s: number, h: { x: number; z: number; r: number }[] = [], each?: () => void) => { for (let i = 0; i < s * 30; i++) { t.update(1 / 30, h); each?.(); } };

describe('carriles', () => {
  it('cada sentido va por su derecha', () => {
    const l = laneLayout({ w: 7, o: 0 } as never);
    expect(laneOffsets(l, true)[0]).toBeGreaterThan(1);
    expect(laneOffsets(l, false)[0]).toBeGreaterThan(1);
  });
});

describe('semáforos', () => {
  it('nunca están en verde las dos fases de un cruce', () => {
    for (let g = 0; g < 20; g++) for (let t = 0; t < 200; t += 0.5) expect(lightAt(g, 0, t) !== 'rojo' && lightAt(g, 1, t) !== 'rojo').toBe(false);
  });
});

describe('tráfico', () => {
  const oneRoad = () => { const g = new Graph(); g.addRoad(road({ o: 1 }), true); return g; };

  it('se para ante la línea con el semáforo en rojo y arranca en verde', () => {
    const g = oneRoad();
    expect(g.addStops([{ p: [150, 0], d: [1, 0], g: 0, f: 0 }])).toBe(1);
    const t = new Traffic(g, 1), c = t.all[0];
    let red = true;
    t.light = () => (red ? 'rojo' : 'verde');
    for (let i = 0; i < 40 && c.x > 100; i++) run(t, 1); // reaparece hasta que quede antes de la línea
    run(t, 25);
    const nose = c.x + c.half;
    expect(nose).toBeLessThan(150.1);
    expect(nose).toBeGreaterThan(146);
    red = false;
    run(t, 2);
    expect(c.v).toBeGreaterThan(2);
  });

  it('no atropella a quien está parado en su carril', () => {
    const t = new Traffic(oneRoad(), 1), c = t.all[0];
    run(t, 1);
    const at = { x: c.x + 25, z: c.z, r: 0.5 };
    if (at.x < 195) { run(t, 6, [at]); expect(c.x + c.half).toBeLessThan(at.x); }
  });

  it.skipIf(!REAL)('en la ciudad real no se amontonan ni se atascan, y todos los semáforos caen en una calzada', () => {
    const city = JSON.parse(readFileSync(CITY, 'utf8')) as City;
    const { drive } = buildNetworks(city), t = new Traffic(drive, 180);
    const stops = drive.out.flat().filter((e) => e.stop?.sig).length;
    expect(stops).toBeGreaterThan(city.signals!.length * 0.9);
    let time = 0, overlaps = 0, still = 0, n = 0, jump = 0;
    t.light = (s) => lightAt(s.g, s.f, time);
    run(t, 60, [], () => { time += 1 / 30; });
    let last = t.all.map((c) => [c.x, c.z]);
    run(t, 60, [], () => {
      time += 1 / 30;
      t.all.forEach((c, i) => { const d = Math.hypot(c.x - last[i][0], c.z - last[i][1]); if (d > 1.2 && d < 40) jump++; });
      last = t.all.map((c) => [c.x, c.z]);
      if (Math.round(time * 30) % 30) return;
      n++;
      t.all.forEach((a, i) => { if (a.v < 0.2) still++; t.all.forEach((b, j) => { if (j > i && Math.hypot(a.x - b.x, a.z - b.z) < 1.8) overlaps++; }); });
    });
    expect(jump).toBeLessThan(60); // no se teletransportan al girar
    expect(overlaps / n).toBeLessThan(3);
    expect(still / n).toBeLessThan(100);
  }, 60_000);
});

describe('atascos', () => {
  it('dos coches encajados al incorporarse no se esperan para siempre', () => {
    const g = new Graph();
    g.addRoad(road({ o: 1 }), true);
    const t = new Traffic(g, 2), [a, b] = t.all as unknown as { t: number; v: number; x: number }[];
    b.t = a.t = 20;
    b.t += 0.4; // uno metido dentro del otro
    a.v = b.v = 0;
    run(t, 6);
    expect(Math.max(a.v, b.v)).toBeGreaterThan(3);
  });

  it('quien entra en una glorieta cede el paso a quien va por ella', () => {
    const g = new Graph();
    g.addRoad(road({ o: 1, rb: 1, p: [-100, 0, 0, 0, 100, 0] }), true);
    g.addRoad(road({ o: 1, p: [0, 100, 0, 0] }), true);
    const t = new Traffic(g, 2), [ring, inc] = t.all as unknown as { path: unknown[]; t: number; v: number; x: number; z: number; yaw: number }[];
    const [e0] = g.out[0], enter = g.out.flat().find((e) => g.nodes[e.from].z === 100)!, exit = g.out[1][0];
    Object.assign(ring, { path: [e0, e0, exit], t: 94, v: 0 });
    Object.assign(inc, { path: [enter, enter, exit], t: 70, v: 6 });
    for (let i = 0; i < 90; i++) { ring.t = Math.min(ring.t, 94); ring.v = 0; t.update(1 / 30); expect(inc.z).toBeGreaterThan(4); }
    run(t, 8);
    expect(inc.x > 5 || inc.z > 50).toBe(true); // en cuanto se despeja, entra
  });

  it.skipIf(!existsSync('public/city/city.json'))('la ciudad sigue circulando tras cinco minutos', () => {
    const city: City = JSON.parse(readFileSync('public/city/city.json', 'utf8')), t = new Traffic(buildNetworks(city).drive, 120), at = { x: 200, z: -300 };
    // esperar en un semáforo o detrás de otro es normal; quedarse parado sin fin, no
    const still = new Map<object, number>();
    for (let s = 0; s < 300 * 10; s++) {
      t.update(0.1, [], at);
      for (const c of t.all) still.set(c, c.v < 0.3 ? (still.get(c) ?? 0) + 0.1 : 0);
    }
    expect([...still.values()].filter((w) => w > 90).length).toBeLessThanOrEqual(2);
  }, 60_000);
});

describe('modelos', () => {
  it('miden lo que dicen, apoyan en el suelo y no llevan geometría rota', () => {
    for (const m of CAR_MODELS) {
      const g = carGeometry(m);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.max.z - b.min.z).toBeCloseTo(CARS[m].L, 0);
      expect(b.min.y).toBeGreaterThan(-0.02);
      expect(b.min.y).toBeLessThan(0.02);
      expect(b.max.y).toBeLessThan(CARS[m].H + 0.35);
      expect([...g.getAttribute('position').array].every(Number.isFinite)).toBe(true);
    }
  });
  it('el reparto cubre todo el rango', () => {
    expect(CAR_MODELS).toContain(pickCar(0));
    expect(CAR_MODELS).toContain(pickCar(0.9999));
  });
});
