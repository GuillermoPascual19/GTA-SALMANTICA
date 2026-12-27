import * as THREE from 'three';
import { SECTORS, sectorOf } from './cityLod';

/**
 * Parte en baldosas las mallas grandes de la ciudad para que three.js pueda descartar
 * (frustum culling) lo que no ve la cámara y lo que queda fuera de la caja de sombras.
 *
 * buildCity junta cada material en una sola malla: pocas llamadas de dibujo, pero la GPU procesa
 * la ciudad entera en cada frame aunque se vea una calle, y otra vez en la pasada de sombras.
 * Con baldosas de `size` m solo se dibuja lo que cae en la vista (y, para las sombras, en los
 * ±120 m de la caja del sol). Las mallas instanciadas (árboles, farolas) se reparten igual.
 *
 * Cada baldosa sale con índice: las dos mitades de un cuadrado comparten vértices y la GPU los calcula una sola vez.
 *
 * Una malla puede pedir otro lado con `userData.tile` y sus triángulos ordenados por rumbo con
 * `userData.facing` (ver cityLod.ts).
 *
 * Se aplica después de construir, sin tocar cómo se construye cada cosa.
 */
export function tileGroup(group: THREE.Group, size = 320, minVerts = 6000) {
  for (const obj of group.children.slice()) {
    const side = (obj.userData.tile as number | undefined) ?? size;
    const key = (x: number, z: number) => `${Math.floor(x / side)},${Math.floor(z / side)}`;
    if (obj instanceof THREE.InstancedMesh) {
      if (obj.count < 64) continue;
      const parts = tileInstances(obj, key);
      if (!parts) continue;
      group.remove(obj);
      for (const p of parts) group.add(p);
      obj.dispose();
    } else if (obj instanceof THREE.Mesh) {
      const g = obj.geometry as THREE.BufferGeometry;
      if (g.getAttribute('position').count < minVerts || Array.isArray(obj.material)) continue;
      const parts = tileMesh(obj, key);
      if (!parts) continue;
      group.remove(obj);
      for (const p of parts) group.add(p);
      g.dispose();
    }
  }
}

function copyFlags(src: THREE.Mesh, dst: THREE.Mesh) {
  dst.name = src.name;
  dst.castShadow = src.castShadow;
  dst.receiveShadow = src.receiveShadow;
  dst.renderOrder = src.renderOrder;
  dst.visible = src.visible;
  dst.position.copy(src.position);
  dst.quaternion.copy(src.quaternion);
  dst.scale.copy(src.scale);
  dst.customDepthMaterial = src.customDepthMaterial;
  dst.customDistanceMaterial = src.customDistanceMaterial;
  dst.userData = { ...src.userData };
}

/** Junta los vértices idénticos de triángulos seguidos. `from`: de qué vértice original sale cada uno de los que quedan. */
function weld(tris: readonly number[], attrs: readonly THREE.BufferAttribute[]) {
  const WINDOW = 6, index = new Uint32Array(tris.length * 3), from: number[] = [];
  const arrays = attrs.map((a) => a.array), sizes = attrs.map((a) => a.itemSize);
  const same = (a: number, b: number) => {
    for (let q = 0; q < arrays.length; q++) {
      const array = arrays[q], n = sizes[q];
      for (let k = 0; k < n; k++) if (array[a * n + k] !== array[b * n + k]) return false;
    }
    return true;
  };
  let at = 0;
  for (const t of tris) for (let v = t * 3; v < t * 3 + 3; v++) {
    let k = from.length - 1;
    const stop = Math.max(-1, k - WINDOW);
    while (k > stop && !same(from[k], v)) k--;
    if (k === stop) k = from.push(v) - 1;
    index[at++] = k;
  }
  return { index, from };
}

/** Reparte los triángulos por la baldosa de su centro. Devuelve null si cabe en una sola. */
function tileMesh(mesh: THREE.Mesh, key: (x: number, z: number) => string): THREE.Mesh[] | null {
  const g0 = mesh.geometry as THREE.BufferGeometry;
  const g = g0.index ? g0.toNonIndexed() : g0;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const tris = pos.count / 3;
  const buckets = new Map<string, number[]>();
  const facing = mesh.userData.facing ? new Uint8Array(tris) : null;
  if (facing) for (let t = 0; t < tris; t++) facing[t] = sectorOf(pos.array, t * 3);
  for (let t = 0; t < tris; t++) {
    const i = t * 3;
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const k = key(x, z);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(t);
  }
  if (buckets.size < 2) return null;
  const names = Object.keys(g.attributes), attrs = names.map((name) => g.getAttribute(name) as THREE.BufferAttribute);
  const out: THREE.Mesh[] = [];
  for (let list of buckets.values()) {
    const part = new THREE.BufferGeometry();
    if (facing) {
      const by: number[][] = Array.from({ length: SECTORS + 1 }, () => []);
      for (const t of list) by[facing[t]].push(t);
      list = by.flat();
      let at = 0;
      part.userData.sectors = [0, ...by.map((b) => (at += b.length * 3))];
    }
    const { index, from } = weld(list, attrs);
    part.setIndex(new THREE.BufferAttribute(from.length > 65535 ? index : new Uint16Array(index), 1));
    for (const [k, name] of names.entries()) {
      const a = attrs[k], n = a.itemSize, src = a.array as Float32Array;
      const arr = new (a.array.constructor as Float32ArrayConstructor)(from.length * n);
      for (let v = 0; v < from.length; v++) for (let q = 0; q < n; q++) arr[v * n + q] = src[from[v] * n + q];
      part.setAttribute(name, new THREE.BufferAttribute(arr, n, a.normalized));
    }
    part.computeBoundingSphere();
    part.computeBoundingBox();
    const m = new THREE.Mesh(part, mesh.material);
    copyFlags(mesh, m);
    out.push(m);
  }
  if (g !== g0) g.dispose();
  return out;
}

/** Reparte las instancias por la baldosa de su posición. */
function tileInstances(mesh: THREE.InstancedMesh, key: (x: number, z: number) => string): THREE.InstancedMesh[] | null {
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    const k = key(p.x, p.z);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(i);
  }
  if (buckets.size < 2) return null;
  const c = new THREE.Color();
  const out: THREE.InstancedMesh[] = [];
  for (const list of buckets.values()) {
    const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
    list.forEach((i, j) => {
      mesh.getMatrixAt(i, m);
      im.setMatrixAt(j, m);
      if (mesh.instanceColor) im.setColorAt(j, mesh.getColorAt(i, c));
    });
    im.computeBoundingSphere();
    im.computeBoundingBox();
    copyFlags(mesh, im);
    out.push(im);
  }
  return out;
}
