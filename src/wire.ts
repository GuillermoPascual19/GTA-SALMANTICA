import * as THREE from 'three';
import { letteringMaterial } from './build/shops';
import { assemble, MIN_VERTS, sideOf, soup } from './chunks';
import { sharedTexture } from './textures';
import { splitMesh, type Attr, type Part } from './tiling';

/**
 * Pasa mallas de un hilo a otro. Los datos grandes (vértices, láminas) se ceden sin copiarlos; los materiales viajan como
 * una descripción y el hilo principal crea uno solo por descripción, así las zonas comparten material, textura y programa.
 */
interface Drawing { bitmap?: ImageBitmap; data?: Uint8Array<ArrayBuffer>; w: number; h: number; srgb: boolean; anisotropy: number }
/** Textura compartida (por su nombre), de una lámina de fotos, o dibujada por este trozo. */
type WireTexture = { key: string } | { photo: number; normal: boolean } | { own: number };
interface WireMaterial {
  kind: 'mate' | 'letras';
  color: [number, number, number];
  vertexColors: boolean;
  side: THREE.Side;
  alphaTest: number;
  glass: boolean;
  offset: [number, number] | null;
  map: WireTexture | null;
  normalMap: WireTexture | null;
}
interface WireFlags { name: string; cast: boolean; receive: boolean; data: Record<string, unknown> }
type WireMesh = WireFlags & { mat: number } & ({ parts: Part[] } | { attrs: Attr[]; index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | null; matrices: Float32Array<ArrayBuffer>; colors: Float32Array<ArrayBuffer> | null; count: number });
export interface Bundle { meshes: WireMesh[]; materials: WireMaterial[]; drawings: Drawing[] }

/** Lámina de fotos en un hilo que no la ha descargado: solo su número. */
export const photoStub = (photo: number, normal: boolean) => { const t = new THREE.Texture(); t.userData.photo = { photo, normal }; return t; };

/** Reparte en baldosas las mallas de `group` y las empaqueta. `within`: las baldosas de la zona. */
export async function pack(group: THREE.Group, tile: number, within?: ReadonlySet<number>): Promise<{ bundle: Bundle; move: Transferable[] }> {
  const move = new Set<Transferable>(), materials: WireMaterial[] = [], drawings: Drawing[] = [], seen = new Map<THREE.Material, number>();
  const texture = async (t: THREE.Texture | null): Promise<WireTexture | null> => {
    if (!t) return null;
    if (t.userData.key) return { key: t.userData.key as string };
    if (t.userData.photo) return t.userData.photo as { photo: number; normal: boolean };
    const img = t.image as OffscreenCanvas | { data: Uint8Array<ArrayBuffer>; width: number; height: number };
    const d: Drawing = { w: img.width, h: img.height, srgb: t.colorSpace === THREE.SRGBColorSpace, anisotropy: t.anisotropy };
    if ('data' in img) move.add((d.data = img.data).buffer);
    else move.add(d.bitmap = await createImageBitmap(img, { imageOrientation: 'flipY' })); // WebGL no da la vuelta a un ImageBitmap al subirlo
    return { own: drawings.push(d) - 1 };
  };
  const material = async (m: THREE.MeshLambertMaterial) => {
    let i = seen.get(m);
    if (i === undefined) {
      i = materials.push({
        kind: m.userData.kind === 'letras' ? 'letras' : 'mate', color: [m.color.r, m.color.g, m.color.b], vertexColors: m.vertexColors, side: m.side, alphaTest: m.alphaTest, glass: 'VIDRIO' in (m.defines ?? {}),
        offset: m.polygonOffset ? [m.polygonOffsetFactor, m.polygonOffsetUnits] : null, map: await texture(m.map), normalMap: await texture(m.normalMap),
      }) - 1;
      seen.set(m, i);
    }
    return i;
  };
  const meshes: WireMesh[] = [];
  for (const o of group.children) {
    if (!(o instanceof THREE.Mesh)) continue;
    const flags = { name: o.name, cast: o.castShadow, receive: o.receiveShadow, data: { ...o.userData }, mat: await material(o.material as THREE.MeshLambertMaterial) };
    if (o instanceof THREE.InstancedMesh) {
      const g = o.geometry as THREE.BufferGeometry, index = (g.index?.array ?? null) as Uint16Array<ArrayBuffer> | null;
      const attrs = Object.keys(g.attributes).map((name) => { const a = g.getAttribute(name) as THREE.BufferAttribute; return { name, array: a.array as Attr['array'], itemSize: a.itemSize, normalized: a.normalized }; });
      const matrices = o.instanceMatrix.array as Float32Array<ArrayBuffer>, colors = (o.instanceColor?.array ?? null) as Float32Array<ArrayBuffer> | null;
      meshes.push({ ...flags, attrs, index, matrices, colors, count: o.count }); // pocas: se copian
      continue;
    }
    const { attrs } = soup(o), small = attrs[0].array.length / attrs[0].itemSize < MIN_VERTS, side = small ? Infinity : sideOf(o, tile);
    const parts = splitMesh({ attrs, side, facing: !!o.userData.facing, within: side === tile ? within : undefined });
    for (const p of parts) { move.add(p.index.buffer); for (const a of p.attrs) move.add(a.array.buffer); }
    meshes.push({ ...flags, parts });
  }
  return { bundle: { meshes, materials, drawings }, move: [...move] };
}

/** Láminas de fotos ya descargadas, en el mismo orden que recibió el otro hilo. */
export type Photos = readonly { map: THREE.Texture; normalMap: THREE.Texture }[];

/** Monta en el hilo principal lo que empaqueta `pack`. Guarda los materiales para que los compartan todos los trozos. */
export class Unpacker {
  private readonly materials = new Map<string, THREE.MeshLambertMaterial>();
  constructor(private readonly photos: Photos) {}

  open({ meshes, materials, drawings }: Bundle): THREE.Mesh[] {
    const textures = drawings.map((d) => {
      const t = d.data ? new THREE.DataTexture(d.data, d.w, d.h, THREE.RedFormat) : new THREE.Texture(d.bitmap);
      t.flipY = false;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = d.anisotropy;
      if (d.srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    });
    const texture = (t: WireTexture | null) => (!t ? null : 'key' in t ? sharedTexture(t.key) : 'own' in t ? textures[t.own] : this.photos[t.photo][t.normal ? 'normalMap' : 'map']);
    const make = (m: WireMaterial) => {
      if (m.kind === 'letras') return letteringMaterial(texture(m.map)!);
      const out = new THREE.MeshLambertMaterial({ vertexColors: m.vertexColors, side: m.side, alphaTest: m.alphaTest, map: texture(m.map), normalMap: texture(m.normalMap) });
      if (m.glass) out.defines = { VIDRIO: '' };
      out.color.setRGB(...m.color, THREE.ColorManagement.workingColorSpace);
      if (m.offset) { out.polygonOffset = true; [out.polygonOffsetFactor, out.polygonOffsetUnits] = m.offset; }
      return out;
    };
    const mats = materials.map((m) => {
      if ([m.map, m.normalMap].some((t) => t && 'own' in t)) return make(m); // su lámina es solo de este trozo
      const key = JSON.stringify(m);
      let mat = this.materials.get(key);
      if (!mat) this.materials.set(key, mat = make(m));
      return mat;
    });
    return meshes.flatMap((w) => {
      const flags = (m: THREE.Mesh) => { m.name = w.name; m.castShadow = w.cast; m.receiveShadow = w.receive; m.userData = { ...w.data }; return m; };
      if ('parts' in w) return assemble(flags(new THREE.Mesh(undefined, mats[w.mat])), w.parts);
      const g = new THREE.BufferGeometry();
      for (const a of w.attrs) g.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
      if (w.index) g.setIndex(new THREE.BufferAttribute(w.index, 1));
      const im = new THREE.InstancedMesh(g, mats[w.mat], w.count);
      im.instanceMatrix = new THREE.InstancedBufferAttribute(w.matrices, 16);
      if (w.colors) im.instanceColor = new THREE.InstancedBufferAttribute(w.colors, 3);
      im.computeBoundingBox();
      im.computeBoundingSphere();
      return [flags(im)];
    });
  }
}
