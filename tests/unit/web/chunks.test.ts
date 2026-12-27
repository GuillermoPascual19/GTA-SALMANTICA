import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { tileGroup } from '../../../src/chunks';

/** Rejilla de n×n cuadrados de 10 m (dos triángulos cada uno), sin índice, como las de buildCity. */
function grid(n: number) {
  const pos: number[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = i * 10, z = j * 10;
    pos.push(x, 0, z, x, 0, z + 10, x + 10, 0, z, x + 10, 0, z, x, 0, z + 10, x + 10, 0, z + 10);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2).fill(0.5), 2));
  return g;
}

describe('baldosas (src/chunks.ts)', () => {
  it('reparte los triángulos sin perder ni duplicar ninguno y conserva material y sombras', () => {
    const mat = new THREE.MeshLambertMaterial();
    const mesh = new THREE.Mesh(grid(40), mat); // 400 × 400 m
    mesh.name = 'suelo';
    mesh.castShadow = true;
    const group = new THREE.Group();
    group.add(mesh);
    tileGroup(group, 100, 10);
    expect(group.children.length).toBe(16);
    let verts = 0;
    for (const c of group.children) {
      const m = c as THREE.Mesh;
      expect(m.material).toBe(mat);
      expect(m.castShadow).toBe(true);
      expect(m.name).toBe('suelo');
      const g = m.geometry as THREE.BufferGeometry;
      expect(g.getAttribute('uv').count).toBe(g.getAttribute('position').count);
      expect(g.boundingSphere!.radius).toBeLessThan(80); // cabe en su baldosa de 100 m
      verts += g.index!.count;
      expect(g.getAttribute('position').count).toBeLessThanOrEqual((g.index!.count * 4) / 6); // las dos mitades de un cuadrado comparten vértices
    }
    expect(verts).toBe(40 * 40 * 6);
  });

  it('reparte las instancias con su posición y su color', () => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 100);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 100; i++) {
      im.setMatrixAt(i, m.makeTranslation((i % 10) * 50, 0, Math.floor(i / 10) * 50));
      im.setColorAt(i, new THREE.Color(i / 100, 0, 0));
    }
    const group = new THREE.Group();
    group.add(im);
    tileGroup(group, 250);
    const parts = group.children as THREE.InstancedMesh[];
    expect(parts.length).toBe(4);
    expect(parts.reduce((s, p) => s + p.count, 0)).toBe(100);
    const reds = new Set<number>();
    const c = new THREE.Color();
    for (const p of parts) for (let i = 0; i < p.count; i++) reds.add(Math.round(p.getColorAt(i, c).r * 100));
    expect(reds.size).toBe(100);
  });

  it('deja tal cual las mallas pequeñas o que caben en una baldosa', () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(grid(3)));
    tileGroup(group, 100, 10);
    expect(group.children.length).toBe(1);
  });
});
