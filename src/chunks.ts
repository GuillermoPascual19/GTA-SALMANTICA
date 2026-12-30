import * as THREE from 'three';
import { splitMesh, tileKey, type Attr, type Job, type Packed, type Part } from './tiling';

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
 * `userData.facing` (ver cityLod.ts). El reparto en sí está en tiling.ts.
 *
 * Se aplica después de construir, sin tocar cómo se construye cada cosa.
 */
export function tileGroup(group: THREE.Group, size = 320, minVerts = MIN_VERTS) {
  for (const obj of group.children.slice()) {
    const side = sideOf(obj, size);
    if (obj instanceof THREE.InstancedMesh) {
      if (obj.count < 64) continue;
      const parts = tileInstances(obj, side);
      if (!parts) continue;
      group.remove(obj);
      for (const p of parts) group.add(p);
      obj.dispose();
    } else if (obj instanceof THREE.Mesh && divisible(obj, minVerts)) {
      const { g, attrs } = soup(obj), parts = splitMesh({ attrs, side, facing: !!obj.userData.facing });
      if (parts.length > 1) replace(group, obj, assemble(obj, parts));
      if (g !== obj.geometry) g.dispose();
    }
  }
}

/** Vértices a partir de los que compensa repartir una malla. */
const MIN_VERTS = 6000;
const sideOf = (o: THREE.Object3D, size: number) => (o.userData.tile as number | undefined) ?? size;
const divisible = (m: THREE.Mesh, minVerts: number) => (m.geometry as THREE.BufferGeometry).getAttribute('position').count >= minVerts && !Array.isArray(m.material);

function replace(group: THREE.Group, mesh: THREE.Mesh, parts: readonly THREE.Mesh[]) {
  group.remove(mesh);
  for (const p of parts) group.add(p);
  (mesh.geometry as THREE.BufferGeometry).dispose();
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

/** Lo que necesita `splitMesh` de una malla. */
function soup(mesh: THREE.Mesh): { g: THREE.BufferGeometry; attrs: Attr[] } {
  const g0 = mesh.geometry as THREE.BufferGeometry, g = g0.index ? g0.toNonIndexed() : g0;
  const attrs = Object.keys(g.attributes).map((name) => {
    const a = g.getAttribute(name) as THREE.BufferAttribute;
    return { name, array: a.array as Packed, itemSize: a.itemSize, normalized: a.normalized };
  });
  return { g, attrs };
}

/** Monta las mallas con lo que devuelve `splitMesh`. */
function assemble(mesh: THREE.Mesh, parts: readonly Part[]) {
  return parts.map(({ index, attrs, sectors, box, radius }) => {
    const g = new THREE.BufferGeometry();
    if (sectors) g.userData.sectors = sectors;
    g.setIndex(new THREE.BufferAttribute(index, 1));
    for (const a of attrs) g.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(...box[0]), new THREE.Vector3(...box[1]));
    g.boundingSphere = new THREE.Sphere(g.boundingBox.getCenter(new THREE.Vector3()), radius);
    const m = new THREE.Mesh(g, mesh.material);
    copyFlags(mesh, m);
    return m;
  });
}

/** Ayudantes que reparten las mallas en otros núcleos mientras el juego prepara el resto. */
export class TilingCrew {
  private constructor(private readonly crew: Worker[]) {}

  /** Los arranca, o devuelve null si el navegador no puede: entonces reparte `tileGroup` en el hilo principal. */
  static async start(size: number): Promise<TilingCrew | null> {
    const crew: Worker[] = [];
    try {
      await Promise.all(Array.from({ length: size }, () => new Promise<void>((resolve, reject) => {
        const w = new Worker(new URL('./tiling.worker.ts', import.meta.url), { type: 'module' });
        crew.push(w);
        w.onmessage = () => resolve();
        w.onerror = reject;
        setTimeout(reject, 5000);
      })));
      return new TilingCrew(crew);
    } catch {
      for (const w of crew) w.terminate();
      return null;
    }
  }

  /** Como `tileGroup`. Los datos se ceden al ayudante sin copiarlos; al acabar, los despide. */
  async tile(group: THREE.Group, size: number, minVerts = MIN_VERTS) {
    const jobs = group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && divisible(o, minVerts))
      .map((mesh) => ({ mesh, parts: null as Part[] | null }));
    // las grandes primero: así acaban todos a la vez
    const queue = jobs.slice().sort((a, b) => a.mesh.geometry.getAttribute('position').count - b.mesh.geometry.getAttribute('position').count);
    await Promise.all(this.crew.map(async (w) => {
      for (let job = queue.pop(); job; job = queue.pop()) {
        const { mesh } = job, { attrs } = soup(mesh);
        job.parts = await new Promise<Part[]>((resolve, reject) => {
          w.onmessage = (e: MessageEvent<Part[]>) => resolve(e.data);
          w.onerror = (e) => reject(new Error(`No se pudo repartir la ciudad: ${e.message}`));
          w.postMessage({ attrs, side: sideOf(mesh, size), facing: !!mesh.userData.facing } satisfies Job, [...new Set(attrs.map((a) => a.array.buffer as ArrayBuffer))]);
        });
      }
      w.terminate();
    }));
    for (const { mesh, parts } of jobs) replace(group, mesh, assemble(mesh, parts!));
    tileGroup(group, size, Infinity); // lo instanciado
  }
}

/** Reparte las instancias por la baldosa de su posición. */
function tileInstances(mesh: THREE.InstancedMesh, side: number): THREE.InstancedMesh[] | null {
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    const k = tileKey(p.x, p.z, side);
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
