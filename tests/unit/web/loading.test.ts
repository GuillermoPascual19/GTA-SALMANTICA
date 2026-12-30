import * as THREE from 'three';
import { expect, it } from 'vitest';
import { LoadClock } from '../../../src/loadClock';
import { Uploader } from '../../../src/scene';
import { splitMesh } from '../../../src/tiling';

it('el reloj de la carga da el total y lo que tarda cada fase', () => {
  let now = 0;
  const clock = new LoadClock(() => now);
  now = 400; clock.mark('datos');
  now = 6100; clock.mark('ciudad');
  expect(clock.summary()).toBe('6,1 s (datos 0,4 · ciudad 5,7)');
});

it('sube la ciudad de cerca a lejos, sin pasarse mucho por fotograma, y la deja como estaba', () => {
  const group = new THREE.Group(), tile = (x: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(300).fill(x), 3)); // 1200 bytes
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g);
    group.add(m);
    return m;
  };
  const far = tile(900), near = tile(10), mid = tile(300);
  group.add(new THREE.Mesh(near.geometry)); // la de la sombra: mismos datos, no se cuenta otra vez
  const up = new Uploader([group], new THREE.Vector3(), 2000), order: THREE.Mesh[][] = [];
  for (let i = 0; i < 5 && !up.done; i++) {
    for (const m of [far, near, mid]) m.visible = false;
    up.before();
    order.push([near, mid, far].filter((m) => m.visible && !m.frustumCulled));
    up.after();
    expect([near, mid, far].every((m) => m.frustumCulled)).toBe(true);
  }
  expect(order).toEqual([[near, mid], [far]]);
});

it('el reparto agrupa por rumbo y no pierde triángulos', () => {
  // dos muros de espaldas y un suelo, en dos baldosas
  const wall = (x: number, flip: boolean) => flip ? [x, 0, 0, x, 3, 0, x, 0, 3] : [x, 0, 0, x, 0, 3, x, 3, 0];
  const array = Float32Array.from([1, 101].flatMap((x) => [...wall(x, false), x, 0, 0, x, 0, 3, x + 3, 0, 0, ...wall(x, true)]));
  const parts = splitMesh({ attrs: [{ name: 'position', array, itemSize: 3, normalized: false }], side: 100, facing: true });
  expect(parts).toHaveLength(2);
  for (const p of parts) {
    expect(p.index).toHaveLength(9);
    expect(p.sectors!.at(-1)).toBe(9);
    expect(p.sectors!.at(-1)! - p.sectors!.at(-2)!).toBe(3); // el suelo, en el grupo de lo que no es vertical
  }
});
