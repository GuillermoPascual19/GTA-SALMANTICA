import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { overlap, Traffic } from '../../../src/agents';
import { laneLayout, laneOffsets } from '../../../src/lanes';
import { CARS, CAR_MODELS, carGeometry, pickCar } from '../../../src/models';
import { buildNetworks, Graph } from '../../../src/network';
import { greenWave, lightAt } from '../../../src/signals';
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

describe('onda verde', () => {
  it('quien sale de un semáforo en verde pilla en verde los siguientes', () => {
    // avenida de un sentido con cinco cruces cada 90 m
    const line = Array.from({ length: 5 }, (_, g) => ({ p: [g * 90, 0] as [number, number], d: [1, 0] as [number, number], w: 8, o: 1 as const, g, f: 0 as const })), ahead = greenWave(line);
    const green = (g: number, t: number) => lightAt(g, 0, t, ahead.get(g)) === 'verde';
    let best = 0;
    for (let t = 0; t < 38; t += 0.5) { let n = 0; while (n < 5 && green(n, t + (n * 90) / 9.5)) n++; best = Math.max(best, n); }
    expect(best).toBe(5);
  });

  it('una plaza de un sentido en redondo cuenta como glorieta, y una manzana no', () => {
    const round = (n: number, r: number, turn: 1 | -1) => { const p: number[] = []; for (let i = 0; i <= n; i++) { const a = (i % n) * turn * (2 * Math.PI / n); p.push(Math.round(Math.cos(a) * r * 10) / 10, Math.round(Math.sin(a) * r * 10) / 10); } return p; };
    const rings = (p: number[]) => { const g = new Graph(); g.addRoad(road({ p, o: 1 }), true); g.findRings(); g.joinRings(); return new Set(g.out.flat().map((e) => e.ring).filter(Boolean)).size; };
    expect(rings(round(10, 18, -1))).toBe(1); // se circula dejando el centro a la izquierda
    expect(rings(round(10, 18, 1))).toBe(0);
    expect(rings(round(4, 30, -1))).toBe(0); // cuatro esquinas de 90°: una manzana
    expect(rings(round(10, 90, -1))).toBe(0); // demasiado grande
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

  it('una arista con dos semáforos respeta los dos', () => {
    const g = oneRoad();
    expect(g.addStops([{ p: [150, 0], d: [1, 0], g: 1, f: 0 }, { p: [80, 0], d: [1, 0], g: 0, f: 0 }])).toBe(2);
    expect(g.out.flat()[0].stops!.map((q) => [Math.round(q.t), q.sig!.g])).toEqual([[80, 0], [150, 1]]);
  });

  /** Dos calles de un carril que se juntan en una, en bucle: el sitio donde se quedaban superpuestos para siempre. */
  const merge = () => {
    const g = new Graph(), one = (p: number[]) => g.addRoad(road({ k: 'residential', o: 1, w: 7.5, p }), true);
    // las dos ramas llegan casi en paralelo (30°), como en Gran Vía: así se veían «delante» el uno al otro
    one([0, 0, 100, 0]);
    one([13.4, 50, 100, 0]);
    one([100, 0, 180, 0]);
    one([180, 0, 180, -60, -30, -60, -30, 0, 0, 0]);
    one([-30, 0, -30, 50, 13.4, 50]);
    return g;
  };
  it('donde se juntan dos calles pasan de uno en uno, sin superponerse ni quedarse esperando', () => {
    const t = new Traffic(merge(), 22), wait = t.all.map(() => 0);
    run(t, 40);
    let overlap = 0, worst = 0, sum = 0, n = 0;
    run(t, 120, [], () => t.all.forEach((a, i) => {
      wait[i] = a.v < 0.3 ? wait[i] + 1 / 30 : 0;
      worst = Math.max(worst, wait[i]);
      sum += a.v; n++;
      for (let j = i + 1; j < t.all.length; j++) if (Math.hypot(a.x - t.all[j].x, a.z - t.all[j].z) < 1.8) overlap++;
    }));
    expect(overlap / (120 * 30)).toBeLessThan(0.02);
    expect(worst).toBeLessThan(30);
    expect(sum / n).toBeGreaterThan(2);
  });

  it('dos coches superpuestos en el mismo carril se separan: uno sale y el otro espera', () => {
    const g = new Graph();
    g.addRoad(road({ o: 1, p: [0, 0, 400, 0] }), true);
    const t = new Traffic(g, 2), [a, b] = t.all as unknown as { x: number; t: number; v: number; lane: number }[];
    a.t = 60; b.t = 60.4; // cada uno creía tener al otro delante y no arrancaba ninguno
    a.v = b.v = a.lane = b.lane = 0;
    run(t, 12);
    expect(Math.max(a.x, b.x)).toBeGreaterThan(90);
    expect(Math.abs(a.x - b.x)).toBeGreaterThan(4);
  });

  it('una glorieta con mucha cola en las entradas sigue moviéndose', () => {
    const g = new Graph(), R = 17, N = 16, p: number[] = [];
    for (let i = 0; i <= N; i++) p.push(Math.round(Math.cos(-(i % N) / N * 2 * Math.PI) * R * 10) / 10, Math.round(Math.sin(-(i % N) / N * 2 * Math.PI) * R * 10) / 10);
    g.addRoad(road({ w: 10.8, o: 1, rb: 1, p }), true);
    // dos calles en U: todo el que sale vuelve a entrar
    for (const k of [1, -1]) g.addRoad(road({ p: [k * R, 0, k * 120, 0, k * 120, k * 120, 0, k * 120, 0, k * R] }), true);
    g.joinRings();
    const ring = g.out.flat().find((e) => e.ring)!.ring!;
    expect(ring.len).toBeGreaterThan(95);
    expect(ring.cap).toBeGreaterThanOrEqual(8); // con 6 (16 m por coche) se formaban colas fuera teniendo sitio dentro
    const t = new Traffic(g, 45), inside = new Set<unknown>();
    let out = 0;
    const count = () => t.all.forEach((c) => { if (Math.hypot(c.x, c.z) < R + 4) inside.add(c); else if (inside.delete(c)) out++; });
    run(t, 120, [], count);
    out = 0;
    run(t, 240, [], count);
    expect(out / 4).toBeGreaterThan(10); // coches por minuto
  });

  it('rodea a quien se ha quedado parado en su carril si cabe por el otro lado', () => {
    const g = new Graph();
    g.addRoad(road({ o: 1, w: 9, p: [0, 0, 400, 0] }), true);
    const t = new Traffic(g, 1), c = t.all[0];
    for (let i = 0; i < 60 && !(c.x < 200 && c.v > 5); i++) run(t, 1);
    const at = { x: c.x + 50, z: c.z, r: 0.9, solid: true };
    let touch = Infinity;
    run(t, 22, [at], () => { if (c.x > at.x - 60) touch = Math.min(touch, Math.hypot(c.x - at.x, c.z - at.z)); });
    expect(c.x).toBeGreaterThan(at.x + 5);
    expect(touch).toBeGreaterThan(1.6);
  });

  it('pasa despacio por los resaltos', () => {
    const g = oneRoad();
    g.addHumps([{ p: [120, 0] }]);
    const t = new Traffic(g, 1), c = t.all[0];
    let over = 0;
    run(t, 60, [], () => { if (Math.abs(c.x - 120) < 1) over = Math.max(over, c.v); });
    expect(over).toBeGreaterThan(3);
    expect(over).toBeLessThan(6.5);
  });

  it.skipIf(!REAL)('con el jugador en el centro sigue fluyendo y nadie se salta un rojo', () => {
    const { drive } = buildNetworks(JSON.parse(readFileSync(CITY, 'utf8')) as City), t = new Traffic(drive, 180);
    let time = 0, red = 0, sum = 0, n = 0;
    t.light = (q) => lightAt(q.g, q.f, time);
    const wait = t.all.map((c) => ({ x: c.x, z: c.z, s: 0 })), last = t.all.map((c) => ({ e: c.path[1], t: c.t }));
    let worst = 0;
    for (let i = 0; i < 150 * 30; i++) {
      time += 1 / 30;
      t.update(1 / 30, [], { x: 0, z: 0 });
      t.all.forEach((c, k) => {
        const e = c.path[1], w = wait[k];
        if (last[k].e === e) for (const q of e.stops ?? []) if (q.sig && last[k].t + c.half < q.t && c.t + c.half >= q.t && t.light(q.sig) === 'rojo') red++;
        last[k] = { e, t: c.t };
        if (Math.hypot(c.x - w.x, c.z - w.z) > 3) wait[k] = { x: c.x, z: c.z, s: 0 };
        else worst = Math.max(worst, w.s += 1 / 30);
        if (time > 60) { sum += c.v; n++; }
      });
    }
    expect((sum / n) * 3.6).toBeGreaterThan(15);
    expect(worst).toBeLessThan(90);
    expect(red).toBeLessThan(3);
  }, 60_000);

  it.skipIf(!REAL)('en la ciudad real no se amontonan ni se atascan, y todos los semáforos caen en una calzada', () => {
    const city = JSON.parse(readFileSync(CITY, 'utf8')) as City;
    const { drive } = buildNetworks(city), t = new Traffic(drive, 180);
    const stops = drive.out.flat().flatMap((e) => e.stops ?? []).filter((q) => q.sig).length;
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
    g.joinRings();
    const t = new Traffic(g, 2), [ring, inc] = t.all as unknown as { path: unknown[]; t: number; v: number; x: number; z: number; yaw: number }[];
    const [e0] = g.out[0], enter = g.out.flat().find((e) => g.nodes[e.from].z === 100)!, exit = g.out[1][0];
    Object.assign(ring, { path: [e0, e0, exit], t: 94, v: 0 });
    Object.assign(inc, { path: [enter, enter, exit], t: 70, v: 6 });
    for (let i = 0; i < 90; i++) { ring.t = Math.min(ring.t, 94); ring.v = 0; t.update(1 / 30); expect(inc.z).toBeGreaterThan(4); }
    run(t, 8);
    expect(inc.x > 5 || inc.z > 50).toBe(true); // en cuanto se despeja, entra
  });

  it.skipIf(!REAL)('la ciudad sigue circulando tras cinco minutos', () => {
    const city: City = JSON.parse(readFileSync(CITY, 'utf8')), t = new Traffic(buildNetworks(city).drive, 120), at = { x: 200, z: -300 };
    // esperar en un semáforo o detrás de otro es normal; quedarse parado sin fin, no
    const still = new Map<object, number>();
    for (let s = 0; s < 300 * 10; s++) {
      t.update(0.1, [], at);
      for (const c of t.all) still.set(c, c.v < 0.3 ? (still.get(c) ?? 0) + 0.1 : 0);
    }
    expect([...still.values()].filter((w) => w > 90).length).toBeLessThanOrEqual(2);
  }, 60_000);
});

/** Segundos que pasan dos coches metidos uno en otro (el rectángulo entero, no solo el centro) y cuánto llega a hundirse. */
const touching = (t: Traffic, s: number, at?: { x: number; z: number }, step?: (dt: number) => void) => {
  let secs = 0, deep = 0;
  for (let i = 0; i < s * 30; i++) {
    step?.(1 / 30);
    t.update(1 / 30, [], at);
    const near = at ? t.all.filter((c) => Math.hypot(c.x - at.x, c.z - at.z) < 160) : t.all;
    near.forEach((a, k) => {
      for (let j = k + 1; j < near.length; j++) {
        if (Math.hypot(a.x - near[j].x, a.z - near[j].z) > 14) continue;
        const d = overlap(a, near[j]);
        if (d > 0.1) { secs += 1 / 30; deep = Math.max(deep, d); }
      }
    });
  }
  return { secs, deep };
};

describe('coches que se atraviesan', () => {
  it('mide el solape con el coche entero, también cruzado', () => {
    const car = (x: number, z: number, yaw: number) => ({ x, z, yaw, half: 2, model: 'compacto' as const });
    expect(overlap(car(0, 0, 0), car(0, 3, 0))).toBeGreaterThan(0.5); // un morro dentro de un maletero, con los centros a 3 m
    expect(overlap(car(0, 0, 0), car(0, 4.5, 0))).toBeLessThanOrEqual(0);
    expect(overlap(car(0, 0, 0), car(2.5, 0, Math.PI / 2))).toBeGreaterThan(0.2);
    expect(overlap(car(0, 0, 0), car(2.2, 0, 0))).toBeLessThanOrEqual(0);
  });

  it('en una calle estrecha de doble sentido se cruzan sin tocarse', () => {
    for (const w of [4.5, 5, 6]) {
      const g = new Graph();
      g.addRoad(road({ k: 'residential', w, p: [0, 0, 150, 0, 150, 80, 0, 80, 0, 0] }), true);
      const t = new Traffic(g, 10);
      run(t, 20);
      expect(touching(t, 90).secs, `calle de ${w} m`).toBe(0);
      expect(t.all.reduce((v, c) => v + c.v, 0) / t.all.length, `calle de ${w} m`).toBeGreaterThan(2);
    }
  });

  it('en un cruce sin semáforo pasan todos y ninguno por encima de otro', () => {
    const g = new Graph(), two = (p: number[]) => g.addRoad(road({ k: 'residential', w: 7, p }), true);
    two([-80, 0, 0, 0, 80, 0]);
    two([0, -80, 0, 0, 0, 80]);
    two([-80, 0, -80, -80, 0, -80, 80, -80, 80, 0, 80, 80, 0, 80, -80, 80, -80, 0]);
    const t = new Traffic(g, 24), seen = new Set<unknown>();
    run(t, 20);
    const r = touching(t, 180, undefined, () => t.all.forEach((c) => { if (Math.hypot(c.x, c.z) < 6) seen.add(c); }));
    expect(r.secs).toBe(0);
    expect(seen.size).toBeGreaterThan(12);
  });

  it.skipIf(!REAL).each([['Rector Esperabé', -80, 672], ['Plaza de España', 500, -300]])('no se atraviesan ni se quedan clavados en %s', (_n, x, z) => {
    const { drive } = buildNetworks(JSON.parse(readFileSync(CITY, 'utf8')) as City), t = new Traffic(drive, 180);
    let time = 0;
    t.light = (q) => lightAt(q.g, q.f, time);
    const still = new Map<object, number>();
    let sum = 0, n = 0;
    const step = (dt: number) => { time += dt; for (const c of t.all) { still.set(c, c.v < 0.3 ? (still.get(c) ?? 0) + dt : 0); sum += c.v; n++; } };
    for (let i = 0; i < 30 * 30; i++) { time += 1 / 30; t.update(1 / 30, [], { x, z }); } // la salida coloca los coches al azar
    expect(touching(t, 150, { x, z }, step).secs).toBeLessThan(1);
    expect((sum / n) * 3.6).toBeGreaterThan(9);
    expect([...still.values()].filter((w) => w > 100).length).toBeLessThanOrEqual(1);
  }, 90_000);
});

describe('modelos', () => {
  it('cada uno tiene su frontal y sigue siendo ligero', () => {
    // la policía lleva el todocamino a propósito
    const own = CAR_MODELS.filter((m) => m !== 'policia').map((m) => {
      const p = carGeometry(m, false).getAttribute('position'), zf = CARS[m].L / 2, face: string[] = [];
      for (let i = 0; i < p.count; i++) if (p.getZ(i) > zf + 0.004) face.push(`${p.getX(i).toFixed(2)},${(p.getY(i) - CARS[m].nose).toFixed(2)}`);
      return face.join(' ');
    });
    expect(new Set(own).size).toBe(own.length);
    for (const m of CAR_MODELS) expect(carGeometry(m).getAttribute('position').count / 3).toBeLessThan(2000);
  });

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
