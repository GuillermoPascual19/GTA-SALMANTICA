import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HIT_SPEED, closingSpeed, headingOf, modelOrigin, standingBody, stepBody, strike, type Body } from '../../../src/knockdown';
import { Graph } from '../../../src/network';
import { Crowd } from '../../../src/people';
import { Collider } from '../../../src/physics';
import type { Road } from '../../../src/types';

const fixed = () => 0.5;
const UP = new THREE.Vector3(0, 1, 0);
const upness = (b: Body) => new THREE.Vector3(0, 1, 0).applyQuaternion(b.q).dot(UP);

/** Atropello a `v` m/s hacia +z de una persona en el origen; simula `secs` segundos a 60 fps. */
function run(v: number, secs: number, collider?: Collider) {
  const b = standingBody(0, 0, 0, Math.PI / 2, 1);
  strike(b, 0, v, 0, 1, v, fixed);
  let minLow = Infinity, maxY = 0, peakPhase = b.phase;
  const o = new THREE.Vector3();
  for (let t = 0; t < secs && b.phase !== 'done'; t += 1 / 60) {
    stepBody(b, 1 / 60, collider);
    modelOrigin(b, o);
    maxY = Math.max(maxY, b.c.y);
    if (b.phase === 'air' || b.phase === 'down') minLow = Math.min(minLow, b.c.y);
    if (b.phase === 'down') peakPhase = 'down';
  }
  return { b, minLow, maxY, peakPhase };
}

describe('atropellos (src/knockdown.ts)', () => {
  it('a 50 km/h lanza al peatón unos 15–20 m hacia delante y lo deja tendido', () => {
    const b = standingBody(0, 0, 0, 0, 1);
    strike(b, 0, 13.9, 0, 1, 13.9, fixed);
    for (let t = 0; t < 6 && b.phase === 'air'; t += 1 / 60) stepBody(b, 1 / 60);
    expect(b.phase).toBe('down');
    expect(b.c.z).toBeGreaterThan(12);
    expect(b.c.z).toBeLessThan(24);
    expect(Math.abs(b.c.x)).toBeLessThan(2);
    // tumbado: el eje del cuerpo casi horizontal, el centro a ras de suelo
    for (let t = 0; t < 0.5; t += 1 / 60) stepBody(b, 1 / 60);
    expect(Math.abs(upness(b))).toBeLessThan(0.15);
    expect(b.c.y).toBeLessThan(0.4);
  });

  it('cuanto más rápido va el coche, más lejos y más alto sale', () => {
    const slow = run(6, 2), fast = run(20, 2);
    expect(fast.maxY).toBeGreaterThan(slow.maxY);
    const far = (v: number) => {
      const b = standingBody(0, 0, 0, 0, 1);
      strike(b, 0, v, 0, 1, v, fixed);
      for (let t = 0; t < 8 && b.phase === 'air'; t += 1 / 60) stepBody(b, 1 / 60);
      return b.c.z;
    };
    expect(far(20)).toBeGreaterThan(far(10) * 1.5);
  });

  it('nunca atraviesa el suelo', () => {
    for (const v of [4, 10, 18, 30]) expect(run(v, 3).minLow).toBeGreaterThan(-0.05);
  });

  it('se levanta tras unos segundos y queda de pie, mirando hacia algún lado', () => {
    const { b } = run(12, 12);
    expect(b.phase).toBe('done');
    expect(upness(b)).toBeGreaterThan(0.99);
    expect(Number.isFinite(headingOf(b))).toBe(true);
    expect(b.c.y).toBeCloseTo(0, 1); // en 'done', `c` son los pies, en el suelo
  });

  it('al que ya va volando delante del coche no se le vuelve a lanzar como si estuviera quieto', () => {
    const b = standingBody(0, 0, 0, 0, 1);
    expect(closingSpeed(b, 0, 14, 0, 1)).toBeCloseTo(14);
    strike(b, 0, 14, 0, 1, 14, fixed);
    const vz = b.v.z;
    expect(closingSpeed(b, 0, 14, 0, 1)).toBeLessThan(HIT_SPEED); // va casi tan rápido como el coche
    // si el coche le alcanza otra vez, se suma la diferencia, no otros 14 m/s
    strike(b, 0, 16, 0, 1, closingSpeed(b, 0, 16, 0, 1), fixed);
    expect(b.v.z).toBeLessThan(16);
    expect(b.v.z).toBeGreaterThan(vz);
  });

  it('rebota en una fachada en vez de atravesarla', () => {
    const wall = new Collider([{ ax: -20, az: 5, bx: 20, bz: 5 }]);
    const b = standingBody(0, 0, 0, 0, 1);
    strike(b, 0, 16, 0, 1, 16, fixed);
    for (let t = 0; t < 4; t += 1 / 60) {
      stepBody(b, 1 / 60, wall);
      expect(b.c.z).toBeLessThan(5);
    }
  });
});

const road = (p: number[]): Road => ({ id: 1, n: null, k: 'residential', w: 7, o: 0, b: 0, tu: 0, l: 0, p });

/** Una calle recta de 400 m a lo largo de z con un peatón, y el coche que viene por ella hacia él. */
function street() {
  const g = new Graph();
  g.addRoad(road([0, -200, 0, 200]), false);
  const crowd = new Crowd(g, 1);
  // acceso a la persona para colocarla y mirarla
  const w = (crowd as unknown as { people: { x: number; z: number; body: Body | null; react: number; v: number }[] }).people[0];
  return { crowd, w };
}

function approach(v: number, react: number) {
  const { crowd, w } = street();
  w.react = react;
  w.v = 0; // quieta para que el coche sepa dónde está
  const player = new THREE.Vector3(999, 0, 999);
  crowd.update(1 / 60, player);
  let hits = 0;
  const car = { x: w.x, z: w.z - 40, y: 0, vx: 0, vz: v, yaw: 0 };
  for (let t = 0; t < 60 / v; t += 1 / 60) {
    car.z += v / 60;
    crowd.update(1 / 60, player, car);
    hits += crowd.hits.count;
  }
  return { hits, w, crowd };
}

describe('peatones y coche del jugador (src/people.ts)', () => {
  it('a quien no le da tiempo a apartarse, el coche lo atropella', () => {
    const { hits, w, crowd } = approach(16, 5);
    // si el coche no frena, alcanza al peatón otra vez cuando cae por delante: puede contar más de un golpe
    expect(hits).toBeGreaterThanOrEqual(1);
    expect(crowd.totalHits).toBe(hits);
    expect(w.body).not.toBeNull();
  });

  it('quien reacciona a tiempo se aparta de un salto', () => {
    const { hits, w } = approach(8, 0.2);
    expect(hits).toBe(0);
    expect(w.body).toBeNull();
  });

  it('un roce lento lo aparta pero no lo tira', () => {
    expect(HIT_SPEED).toBeGreaterThan(2);
    const { hits } = approach(2.5, 5);
    expect(hits).toBe(0);
  });

  it('la gente esquiva un poco, pero de frente se atropella a la mayoría y de refilón se libra buena parte', () => {
    const g = new Graph();
    g.addRoad(road([0, -200, 0, 200]), false);
    const crowd = new Crowd(g, 200);
    const people = (crowd as unknown as { people: { x: number; z: number; v: number; t: number }[] }).people;
    const all = [...people];
    const far = new THREE.Vector3(999, 0, 999);
    const rate = (lateral: number) => {
      let hit = 0;
      for (const w of all) {
        people.splice(0, people.length, w);
        Object.assign(w, { t: 200, push: 0, alert: 0, scare: 0, body: null });
        crowd.update(1 / 60, far);
        const v = 50 / 3.6, car = { x: w.x + lateral, z: w.z - 40, y: 0, vx: 0, vz: v, yaw: 0 };
        for (let t = 0; t < 50 / v; t += 1 / 60) {
          car.z += v / 60;
          crowd.update(1 / 60, far, car);
          if (crowd.hits.count) { hit++; break; }
        }
      }
      return hit / all.length;
    };
    const head = rate(0), graze = rate(1.4);
    expect(head).toBeGreaterThan(0.65);
    expect(head).toBeLessThan(0.97); // alguno se libra
    expect(graze).toBeLessThan(0.5);
  });

  it('después del atropello se levanta y vuelve a andar por la calle', () => {
    const { w, crowd } = approach(16, 5);
    const player = new THREE.Vector3(999, 0, 999);
    w.v = 1.2;
    for (let t = 0; t < 12; t += 1 / 60) crowd.update(1 / 60, player);
    expect(w.body).toBeNull();
    const z0 = w.z;
    for (let t = 0; t < 2; t += 1 / 60) crowd.update(1 / 60, player);
    expect(Math.abs(w.z - z0)).toBeGreaterThan(1); // anda otra vez
    expect(Math.abs(w.x)).toBeLessThan(8); // de vuelta en su acera
  });
});
