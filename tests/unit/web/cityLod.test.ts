import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { tileGroup } from '../../../src/chunks';
import { CityLod, markDetail, markFacing } from '../../../src/cityLod';

/** Muros verticales de 10 × 10 m sobre circunferencias, mirando hacia fuera, y un suelo por muro. */
function walls() {
  const pos: number[] = [];
  for (let i = 0; i < 400; i++) {
    const a = i * 2.399963, cx = (i % 20) * 60, cz = Math.floor(i / 20) * 60, nx = Math.cos(a), nz = Math.sin(a), tx = -nz * 5, tz = nx * 5;
    pos.push(cx - tx, 0, cz - tz, cx - tx, 10, cz - tz, cx + tx, 0, cz + tz);
    pos.push(cx, 0, cz, cx, 0, cz + 5, cx + 5, 0, cz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial());
}

/** Triángulos que se dibujan y triángulos que miran a la cámara, por sus coordenadas. */
function drawn(group: THREE.Group, eye: THREE.Vector3) {
  const seen = new Set<string>(), needed = new Set<string>(), t = new THREE.Triangle(), n = new THREE.Vector3();
  for (const m of group.children as THREE.Mesh[]) {
    const p = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 3) {
      t.a.fromBufferAttribute(p, i); t.b.fromBufferAttribute(p, i + 1); t.c.fromBufferAttribute(p, i + 2);
      const key = [...t.a.toArray(), ...t.b.toArray()].join();
      if (m.geometry.groups.some((g) => i >= g.start && i < g.start + g.count)) seen.add(key);
      if (t.getNormal(n).dot(eye.clone().sub(t.a)) > 0) needed.add(key);
    }
  }
  return { seen, needed };
}

describe('lo que se dibuja de cada baldosa (src/cityLod.ts)', () => {
  it('nunca quita un triángulo que mire a la cámara y ahorra muros de espaldas', () => {
    const mesh = walls(), group = new THREE.Group();
    markFacing(mesh);
    group.add(mesh);
    tileGroup(group, 200, 10);
    const lod = new CityLod(group);
    for (const eye of [new THREE.Vector3(-300, 2, -200), new THREE.Vector3(570, 2, 570), new THREE.Vector3(900, 150, 1500)]) {
      lod.update(eye, 0);
      // la cuenta sigue valiendo si la cámara se mueve menos de un metro
      for (const at of [eye, eye.clone().add(new THREE.Vector3(0.6, 0, -0.6))]) {
        const { seen, needed } = drawn(group, at);
        expect([...needed].filter((k) => !seen.has(k))).toEqual([]);
        expect(seen.size).toBeLessThan(700); // de 800
      }
    }
  });

  it('dibuja enteros los edificios que pueden dar sombra', () => {
    const mesh = walls(), group = new THREE.Group();
    mesh.castShadow = true;
    markFacing(mesh);
    group.add(mesh);
    tileGroup(group, 200, 10);
    new CityLod(group).update(new THREE.Vector3(500, 2, 500), 5000);
    expect(drawn(group, new THREE.Vector3()).seen.size).toBe(800);
  });

  it('enciende el relieve menudo solo cerca de la cámara', () => {
    const mesh = walls(), group = new THREE.Group();
    markDetail(mesh);
    group.add(mesh);
    tileGroup(group, 320, 10);
    const lod = new CityLod(group), on = () => group.children.filter((m) => m.visible).length;
    expect(on()).toBe(group.children.length); // todo encendido al empezar: así se sube a la GPU en la carga
    lod.update(new THREE.Vector3(0, 2, 0), 300);
    expect(on()).toBeGreaterThan(0);
    expect(on()).toBeLessThan(group.children.length / 3);
    lod.update(new THREE.Vector3(500, 400, 500), 300);
    expect(on()).toBe(0);
  });
});
