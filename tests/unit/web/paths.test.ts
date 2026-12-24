import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Crowd } from '../../../src/agents';
import { FollowCamera } from '../../../src/followCamera';
import { buildPaths } from '../../../src/network';
import { Collider } from '../../../src/physics';
import { CarriagewayIndex } from '../../../src/roads';
import { canWalk, lightAt } from '../../../src/signals';
import { buildHumps } from '../../../src/humps';
import { humpProfile, setHumps, surfaceAt } from '../../../src/terrain';
import type { City, Road } from '../../../src/types';
import { PlayerCar } from '../../../src/vehicle';

const road = (p: number[], extra: Partial<Road> = {}): Road => ({ id: 1, n: null, k: 'residential', w: 7, o: 0, b: 0, tu: 0, l: 0, p, ...extra });
/** Un cruce de cuatro calles con un paso de cebra en una de ellas y otro con semáforo en otra. */
const roads = [road([-80, 0, 0, 0]), road([0, 0, 80, 0]), road([0, -80, 0, 0]), road([0, 0, 0, 80])];
const city = {
  roads, buildings: [], signals: [{ p: [-12, 0], d: [1, 0], w: 7, o: 0, g: 0, f: 0 }],
  crossings: [{ p: [0, 10], u: [0, 1], w: 7 }, { p: [-10, 0], u: [1, 0], w: 7, s: 1 }],
} as unknown as City;

describe('por dónde andan los peatones', () => {
  const g = buildPaths(city), onRoad = new CarriagewayIndex(roads, -0.1);
  it('hay aceras a los dos lados y solo los pasos cruzan la calzada', () => {
    const edges = g.out.flat();
    expect(edges.filter((e) => e.kind === 'cebra')).toHaveLength(4); // dos pasos, en los dos sentidos
    expect(edges.filter((e) => e.sig)).toHaveLength(2);
    for (const e of edges) {
      const a = g.nodes[e.from], b = g.nodes[e.to];
      const cross = [0.1, 0.3, 0.5, 0.7, 0.9].some((k) => onRoad.hits(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k));
      expect(cross).toBe(e.kind === 'cebra');
    }
  });

  it('nadie pisa la calzada fuera de los pasos, ni cruza en rojo, ni da saltos en las esquinas', () => {
    const crowd = new Crowd(g, 60), at = new THREE.Vector3(500, 0, 500);
    let time = 0, off = 0, jump = 0, crossed = 0, late = 0;
    crowd.light = (s, secs) => canWalk(s, time, secs);
    let last = crowd.walkers.map((w) => [w.x, w.z]);
    for (let i = 0; i < 120 * 30; i++) {
      time += 1 / 30;
      crowd.update(1 / 30, at);
      crowd.walkers.forEach((w, k) => {
        if (i > 60 && Math.hypot(w.x - last[k][0], w.z - last[k][1]) > 0.3) jump++;
        if (i > 60 && onRoad.hits(w.x, w.z)) {
          const zebra = Math.abs(w.z - 10) < 3, lights = Math.abs(w.x + 10) < 3 && Math.abs(w.z) < 4;
          if (zebra || lights) crossed++; else off++;
          if (lights && lightAt(0, 0, time) !== 'rojo') late++;
        }
      });
      last = crowd.walkers.map((w) => [w.x, w.z]);
    }
    expect(crossed).toBeGreaterThan(50);
    expect(off).toBe(0);
    expect(jump).toBe(0);
    expect(late / crossed).toBeLessThan(0.02);
  });
});

describe('resaltos', () => {
  it('el paso sobreelevado mide 10 cm, con 4 m de meseta y rampas de 1 m', () => {
    expect([0, 1.9, 2.5, 3, 5].map((a) => humpProfile('paso', a))).toEqual([0.1, 0.1, expect.closeTo(0.05), 0, 0]);
    expect(humpProfile('lomo', 0)).toBeCloseTo(0.06);
  });

  it('el coche lo sube y lo nota, despacio sin despegar y deprisa por los aires', () => {
    setHumps([{ p: [0, 40], u: [0, 1], w: 7, k: 'paso' }]);
    try {
      expect(surfaceAt(0, 40) - surfaceAt(0, 0)).toBeCloseTo(0.1);
      expect(surfaceAt(5, 40)).toBeCloseTo(surfaceAt(0, 0)); // fuera de la calzada no hay nada
      const pass = (kmh: number) => {
        const c = new PlayerCar(130 / 3.6), base = surfaceAt(0, 0);
        c.place(0, 0, 0);
        c.vel.set(0, 0, kmh / 3.6);
        let top = 0, air = 0;
        while (c.pos.z < 60) { c.update(1 / 60, { throttle: 0.4, steer: 0, handbrake: false }, new Collider([]), []); top = Math.max(top, c.pos.y - base); if (!c.grounded) air++; }
        return { top, air };
      };
      expect(pass(25).top).toBeCloseTo(0.1, 1);
      expect(pass(25).air).toBe(0);
      expect(pass(110).air).toBeGreaterThan(0);
    } finally { setHumps([]); }
  });

  it('se dibujan con todas las caras hacia arriba, también las de la rampa del fondo', () => {
    try {
      const p = buildHumps({ humps: [{ p: [0, 40], u: [0, 1], w: 7, k: 'paso' }] } as never)!.geometry.getAttribute('position');
      let down = 0;
      for (let i = 0; i < p.count; i += 3) {
        const y = (p.getZ(i + 1) - p.getZ(i)) * (p.getX(i + 2) - p.getX(i)) - (p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i));
        if (y < -1e-6) down++;
      }
      expect(p.count).toBeGreaterThan(300);
      expect(down).toBe(0);
    } finally { setHumps([]); }
  });
});

describe('cámara del coche', () => {
  it('no da tirones aunque los fotogramas duren distinto', () => {
    const c = new PlayerCar(130 / 3.6), cam = new THREE.PerspectiveCamera(60, 1.7, 0.3, 1000), f = new FollowCamera(cam), none = new Collider([]);
    c.place(0, 0, 0);
    c.vel.set(0, 0, 25);
    f.behind(0, true);
    let prev = 0, worst = 0;
    for (let i = 0; i < 400; i++) {
      const dt = [1 / 60, 1 / 30, 1 / 60, 1 / 25, 1 / 40][i % 5];
      c.update(dt, { throttle: 0.6, steer: 0, handbrake: false }, none, []);
      f.chase(dt, c, 1.6, 7, { looking: false, back: false, shake: 0 }, none);
      const d = cam.position.distanceTo(c.pos);
      if (i > 200) worst = Math.max(worst, Math.abs(d - prev));
      prev = d;
    }
    expect(worst).toBeLessThan(0.02);
  });
});
