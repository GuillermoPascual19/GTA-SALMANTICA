import { describe, expect, it } from 'vitest';
import { Combo, LINK, Stunts } from '../../../src/combo';
import { Progress } from '../../../src/game';
import { Pigeons } from '../../../src/pigeons';
import { Collider, type Obstacle } from '../../../src/physics';
import { Edges, Skater, type SkateInput } from '../../../src/skate';
import type { Road } from '../../../src/types';
import * as THREE from 'three';

const road = (p: number[], over: Partial<Road> = {}): Road => ({ id: 1, n: 'Calle', k: 'residential', w: 6, o: 0, b: 0, tu: 0, l: 0, p, ...over });
const make = (edges = new Edges([], []), speed = 7) => {
  const combo = new Combo(), s = new Skater(edges, combo, () => 0.5);
  s.mount(new THREE.Vector3(), 0, speed);
  return { s, combo };
};
const idle: SkateInput = { x: 0, z: 0, ollie: false, flip: false, grab: false, grind: false };
const none = new Collider([]);
/** Avanza `secs`; devuelve los motivos de las caídas. */
const run = (s: Skater, secs: number, i: Partial<SkateInput> = {}, col = none, obs: Obstacle[] = [], each = () => {}) => {
  const bails: string[] = [];
  for (let t = 0; t < secs - 1e-6; t += 1 / 60) { s.update(1 / 60, { ...idle, ...i }, col, obs); if (s.events.bail) bails.push(s.events.bail); each(); }
  return bails;
};
const ollie = (s: Skater, charge = 0.6) => { run(s, 1 / 60); run(s, charge, { ollie: true }); run(s, 1 / 60); };

describe('combos', () => {
  it('multiplica por lo encadenado, paga menos por repetir y se cobra al parar', () => {
    const c = new Combo();
    c.add('Kickflip', 150); c.add('Kickflip', 150); c.add('Ollie', 50);
    expect(c.lines[0].points).toBeCloseTo(250);
    expect(c.total).toBe(300 * 3);
    expect(c.update(LINK - 0.1, false)).toBe(0);
    expect(c.update(5, true)).toBe(0); // en el aire no corre el tiempo
    expect(c.update(LINK, false)).toBe(900);
    expect(c.active).toBe(false);
  });

  it('un choque al volante pierde el combo; derrapar, saltar y rozar suman', () => {
    const c = new Combo(), s = new Stunts(c), base = { speed: 20, skid: 0, air: false, crash: 0, gap: Infinity };
    for (let i = 0; i < 60; i++) s.update(1 / 60, { ...base, skid: 0.8 });
    for (let i = 0; i < 40; i++) s.update(1 / 60, { ...base, air: true });
    s.update(1 / 60, base);
    s.update(1 / 60, { ...base, gap: 0.4 });
    s.update(1 / 60, { ...base, gap: 3 });
    expect(c.lines.map((l) => l.name)).toEqual(['Derrape', 'Salto', 'Por los pelos']);
    expect(s.update(1 / 60, { ...base, crash: 6 })).toBeGreaterThan(1000);
    expect(c.active).toBe(false);
  });

  it('guarda el mejor combo', () => {
    const mem = new Map<string, string>(), store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const p = new Progress(store);
    expect(p.record(900)).toBe(true);
    expect(p.record(800)).toBe(false);
    expect(new Progress(store).best).toBe(900);
  });
});

describe('monopatín', () => {
  it('rema hasta unos 30 km/h y frena', () => {
    const { s } = make(undefined, 0);
    run(s, 12, { z: -1 });
    expect(s.speed).toBeGreaterThan(7);
    expect(s.speed).toBeLessThan(9.5);
    run(s, 2, { z: 1 });
    expect(s.speed).toBe(0);
  });

  it('el ollie cargado sube alrededor de un metro y un toque, mucho menos', () => {
    const top = (charge: number) => { const { s } = make(); let y = 0; ollie(s, charge); run(s, 1.2, {}, none, [], () => { y = Math.max(y, s.pos.y); }); expect(s.state).toBe('roll'); return y; };
    expect(top(0.6)).toBeGreaterThan(0.9);
    expect(top(0.6)).toBeLessThan(1.2);
    expect(top(0.02)).toBeLessThan(0.5);
  });

  it('kickflip y giro de 180 cuentan si se aterriza recto', () => {
    const { s, combo } = make();
    ollie(s);
    run(s, 1 / 60, { flip: true });
    run(s, 0.5, { x: 1 });
    expect(run(s, 0.6)).toEqual([]);
    expect(s.state).toBe('roll');
    expect(combo.lines.map((l) => l.name)).toEqual(['Ollie', 'Kickflip', 'Giro de 180']);
  });

  it('se cae si aterriza cruzado o con la tabla a medio girar, y luego se levanta', () => {
    const a = make().s;
    ollie(a);
    run(a, 0.25, { x: 1 });
    expect(run(a, 0.8)).toEqual(['Has caído cruzado']);
    run(a, 2);
    expect(a.state).toBe('roll');
    const b = make().s;
    ollie(b);
    run(b, 0.55);
    expect(run(b, 0.6, { flip: true })).toEqual(['La tabla no había terminado de girar']);
  });

  it('una pared de frente tira; de refilón solo desvía', () => {
    const wall = new Collider([{ ax: -20, az: 8, bx: 20, bz: 8 }]);
    expect(run(make().s, 2, {}, wall)).toEqual(['¡Menudo golpe!']);
    const { s } = make(), side = new Collider([{ ax: 0.6, az: -5, bx: -1.5, bz: 30 }]);
    expect(run(s, 2, {}, side)).toEqual([]);
    expect(s.pos.z).toBeGreaterThan(8);
    expect(run(make().s, 2, {}, none, [{ x: 0, z: 8, yaw: 0, v: 0 }])).toEqual(['¡Menudo golpe!']);
  });

  it('se desliza por el bordillo de tramo en tramo y salta al final', () => {
    // el bordillo izquierdo de una calle hacia +z cuyo eje pasa a 3,12 m
    const { s, combo } = make(new Edges([road([-3.12, 4, -3.12, 40])], []));
    ollie(s, 0.3);
    let far = 0;
    run(s, 2.5, { grind: true }, none, [], () => { if (s.state === 'grind') far = s.pos.z; });
    expect(combo.lines.map((l) => l.name)).toContain('Por el bordillo');
    expect(far).toBeGreaterThan(14); // más de un trozo de 8 m
    expect(Math.abs(s.pos.x)).toBeLessThan(0.05);
    run(s, 6);
    expect(s.state).toBe('roll');
  });

  it('los bordillos no cruzan las calles transversales', () => {
    const cross = new Edges([road([-40, 0, 40, 0]), road([0, -40, 0, 40], { id: 2, n: 'Otra', w: 8 })], []);
    expect(cross.nearest(0, 3.12, 0, 0.5)).toBeNull();
    expect(cross.nearest(20, 3.12, 0, 0.5)).not.toBeNull();
  });

  it('sin corregir se pierde el equilibrio; corrigiendo se aguanta', () => {
    const lost = make().s;
    lost.balance = 0;
    run(lost, 1 / 60, { grind: true });
    lost.balance = 0.2;
    expect(run(lost, 2, { grind: true })).toEqual(['Has perdido el equilibrio']);
    const { s } = make();
    run(s, 1 / 60, { grind: true });
    s.balance = 0.2;
    for (let k = 0; k < 180; k++) s.update(1 / 60, { ...idle, grind: true, z: -Math.sign(s.balance) }, none, []);
    expect(s.manual || Math.abs(s.speed) < 1.6).toBe(true);
    expect(s.state).toBe('roll');
  });
});

describe('palomas', () => {
  const flock = () => { let k = 0; return new Pigeons([[0, 0]], () => true, () => ((k = (k * 16807 + 11) % 2147483647) / 2147483647)); };
  it('ignoran a quien pasea y echan a volar si alguien llega corriendo; luego vuelven', () => {
    const p = flock(), step = (secs: number, v: number, x: number) => { let n = 0; for (let t = 0; t < secs; t += 1 / 60) n += p.update(1 / 60, { x: 0, z: 0 }, [{ x, z: 0, v }]); return n; };
    expect(p.flocks[0].birds.length).toBe(14);
    expect(step(3, 1.5, 3)).toBe(0);
    expect(step(3, 6, 3)).toBe(1);
    expect(Math.min(...p.flocks[0].birds.map((b) => b.y))).toBeGreaterThan(5);
    step(25, 0, 60);
    expect(Math.max(...p.flocks[0].birds.map((b) => b.y))).toBeLessThan(0.6);
  });
});
