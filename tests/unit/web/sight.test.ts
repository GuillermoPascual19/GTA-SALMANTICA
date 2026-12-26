import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { crowdGeometry, thin } from '../../../src/human';
import { Sight, type Block } from '../../../src/sight';

const block = (x0: number, z0: number, x1: number, z1: number, top: number): Block => ({ r: [x0, z0, x1, z0, x1, z1, x0, z1], holes: [], top });
/** Cámara en `at` mirando hacia `to`. */
function look(at: [number, number, number], to: [number, number, number]) {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 1200);
  c.position.set(...at);
  c.lookAt(...to);
  return c;
}
const cube = (x: number, y: number, z: number, h = 1) => new THREE.Box3(new THREE.Vector3(x - h, y - h, z - h), new THREE.Vector3(x + h, y + h, z + h));

describe('lo que tapan los edificios (src/sight.ts)', () => {
  // una manzana de 15 m de alto a 10 m de la cámara
  const sight = new Sight([block(-40, 10, 40, 30, 15)], 400);

  it('descarta lo que queda detrás y conserva lo que asoma por encima o por los lados', () => {
    sight.update(look([0, 2, 0], [0, 2, 50]));
    expect(sight.box(cube(0, 2, 80))).toBe(false);
    expect(sight.spot(0, 0, 80, 2, 3)).toBe(false);
    expect(sight.box(cube(0, 2, 5))).toBe(true); // delante
    expect(sight.spot(0, 0, -50, 2, 3)).toBe(false); // detrás de la cámara
    expect(sight.box(cube(0, 120, 80))).toBe(false); // fuera de la pantalla
    sight.update(look([0, 2, 0], [0, 60, 50]));
    expect(sight.box(cube(0, 120, 80))).toBe(true); // una torre, mirando hacia arriba
    sight.update(look([0, 2, 0], [50, 2, 10]));
    expect(sight.box(cube(100, 2, 5))).toBe(true); // al lado de la manzana
  });

  it('desde el aire o desde dentro de un edificio no descarta nada', () => {
    sight.update(look([0, 90, -60], [0, 0, 60]));
    expect(sight.box(cube(0, 2, 80))).toBe(true);
    sight.update(look([0, 2, 11], [0, 2, 50]));
    expect(sight.box(cube(0, 2, 80))).toBe(true);
  });

  it('un patio no tapa', () => {
    const open = new Sight([{ ...block(-60, 10, 60, 90, 15), holes: [[-50, 5, 50, 5, 50, 80, -50, 80]] }], 400);
    open.update(look([0, 2, 0], [0, 2, 50]));
    expect(open.box(cube(0, 2, 70))).toBe(true);
    expect(open.box(cube(0, 2, 120))).toBe(false);
  });

  it('nunca descarta un punto con la línea de visión libre', () => {
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const blocks = Array.from({ length: 60 }, () => { const x = rnd() * 500 - 250, z = rnd() * 500 - 250; return block(x, z, x + 6 + rnd() * 40, z + 6 + rnd() * 40, 4 + rnd() * 25); });
    const city = new Sight(blocks, 400);
    /** ¿Atraviesa el segmento algún edificio? */
    const blocked = (a: THREE.Vector3, b: THREE.Vector3) => blocks.some(({ r, top }) => {
      const hit = new THREE.Ray(a, b.clone().sub(a).normalize()).intersectBox(new THREE.Box3(new THREE.Vector3(r[0], -100, r[1]), new THREE.Vector3(r[2], top, r[5])), new THREE.Vector3());
      return hit !== null && hit.distanceTo(a) < a.distanceTo(b);
    });
    let hidden = 0;
    for (let k = 0; k < 40; k++) {
      const eye = new THREE.Vector3(rnd() * 400 - 200, 1.5 + rnd() * 12, rnd() * 400 - 200), a = rnd() * 6.28;
      const camera = look(eye.toArray(), [eye.x + Math.sin(a) * 10, eye.y - 1, eye.z + Math.cos(a) * 10]);
      city.update(camera);
      for (let q = 0; q < 200; q++) {
        const p = new THREE.Vector3(rnd() * 700 - 350, rnd() * 20, rnd() * 700 - 350), s = p.clone().project(camera);
        if (s.z > 1 || Math.abs(s.x) > 1 || Math.abs(s.y) > 1) continue;
        const seen = city.box(cube(p.x, p.y, p.z, 0.05));
        if (!blocked(eye, p)) expect(seen).toBe(true);
        if (!seen) hidden++;
      }
    }
    expect(hidden).toBeGreaterThan(200); // y descarta de verdad
  });
});

describe('peatones muy lejanos (src/human.ts)', () => {
  it('la malla sencilla conserva la silueta con muchos menos triángulos', () => {
    const full = crowdGeometry({ build: 'ancho', top: 'cazadora', bottom: 'pantalon', hair: 'corto' }, 5.6, { skin: 0, top: 1, bottom: 2, skirt: 2, shoes: 3, hair: 4, accent: 5, legs: 6, eye: 0, dark: 3, lip: 0 });
    const far = thin(full, 0.09);
    expect(far.index!.count).toBeLessThan(full.index!.count / 3);
    full.computeBoundingBox(); far.computeBoundingBox();
    const a = full.boundingBox!.getSize(new THREE.Vector3()), b = far.boundingBox!.getSize(new THREE.Vector3());
    for (const k of ['x', 'y', 'z'] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.1);
  });
});
