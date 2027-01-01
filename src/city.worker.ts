import * as THREE from 'three';
import bigShoulders from '@fontsource/big-shoulders-display/files/big-shoulders-display-latin-800-normal.woff2?url';
import { splitZones, type Zone } from './build/zones';
import { buildBlocks, buildGround, prepareBlocks, prepareCity, type GroundLayer } from './city';
import { openCity, type CityFiles } from './loader';
import { crowdBodies } from './people';
import type { Block } from './sight';
import { skyMap, type SkyMap } from './skylight';
import { groundY } from './terrain';
import type { BakedFace, FacadeAtlas } from './textures';
import type { City } from './types';
import { pack, photoStub, type Bundle } from './wire';

/** Hilo que construye trozos de la ciudad (ver cityStream.ts). */
export interface Setup { files: CityFiles; faces: BakedFace[][]; tile: number; start: [number, number] }
export type Task = { ground: readonly GroundLayer[] } | { zone: number } | { works: true } | { sky: true };
/** La gente no necesita los datos de la ciudad: se hace mientras se descargan. */
export type Order = { people: true } | { setup: Setup } | { task: Task };
export type Body = { attrs: { name: string; array: Float32Array<ArrayBuffer>; itemSize: number }[]; index: Uint32Array<ArrayBuffer> | Uint16Array<ArrayBuffer> };
export interface Built { bundle: Bundle; walls: Float64Array<ArrayBuffer>; blocks: Block[]; ms: number }
export type Reply = { ready: { at: [number, number]; tiles: number[] }[] } | { built: Built } | { sky: SkyMap } | { people: Body[] } | { failed: string };

let city: City, decks: ReturnType<typeof prepareCity>, blocks: ReturnType<typeof prepareBlocks>, zones: Zone[], tile: number;
let atlases: NonNullable<FacadeAtlas>[];
/** Zona sin edificios, para construir solo lo que no es de ninguna. */
const NOBODY: Zone = { owns: new Set(), near: new Set(), tiles: new Set(), at: [0, 0] };

async function setup(s: Setup): Promise<Reply> {
  // los rótulos se dibujan con esta letra; si no llega, con la siguiente de su lista
  const font = new FontFace('Big Shoulders Display', `url(${bigShoulders})`, { weight: '700' });
  const fonts = (self as unknown as { fonts: FontFaceSet }).fonts, loaded = font.load().then(() => { fonts.add(font); }, () => {});
  city = openCity(s.files);
  tile = s.tile;
  decks = prepareCity(city);
  blocks = prepareBlocks(city);
  zones = splitZones(blocks.solids, ...s.start, tile);
  atlases = s.faces.map((faces, i) => ({ map: photoStub(i, false), normalMap: photoStub(i, true), faces }) as NonNullable<FacadeAtlas>);
  await loaded;
  return { ready: zones.map((z) => ({ at: z.at, tiles: [...z.tiles] })) };
}

async function run(task: Task): Promise<{ reply: Reply; move: Transferable[] }> {
  const t0 = performance.now();
  if ('sky' in task) {
    const sky = skyMap(blocks.solids.filter((s) => s.y0 < s.g0 + 1).map((s) => ({ r: s.outer, holes: s.holes, top: s.eave })), city.meta.halfSize, groundY);
    return { reply: { sky }, move: [sky.data.buffer] };
  }
  const group = new THREE.Group(), zone = 'zone' in task ? zones[task.zone] : NOBODY;
  let made: Pick<Built, 'walls' | 'blocks'> = { walls: new Float64Array(0), blocks: [] };
  if ('ground' in task) buildGround(city, decks, group, task.ground);
  else {
    const b = buildBlocks(city, decks, blocks, atlases, group, zone, 'works' in task);
    const walls = new Float64Array(b.walls.length * 7);
    b.walls.forEach((w, i) => walls.set([w.ax, w.az, w.bx, w.bz, w.y0 ?? NaN, w.y1 ?? NaN, w.car ? 1 : 0], i * 7));
    made = { walls, blocks: b.blocks };
  }
  const { bundle, move } = await pack(group, tile, zone.tiles.size ? zone.tiles : undefined);
  return { reply: { built: { bundle, ...made, ms: performance.now() - t0 } }, move: [...move, made.walls.buffer] };
}

addEventListener('message', (e: MessageEvent<Order>) => {
  const order = e.data, send = (r: Reply, transfer: Transferable[] = []) => postMessage(r, { transfer });
  if ('people' in order) {
    const people = crowdBodies().map((g): Body => ({ attrs: Object.entries(g.attributes).map(([name, a]) => ({ name, array: a.array as Float32Array<ArrayBuffer>, itemSize: a.itemSize })), index: g.index!.array as Body['index'] }));
    send({ people }, people.flatMap((b) => [b.index.buffer, ...b.attrs.map((a) => a.array.buffer)]));
  } else ('setup' in order ? setup(order.setup).then((r) => send(r)) : run(order.task).then(({ reply, move }) => send(reply, move)))
    .catch((err: unknown) => send({ failed: err instanceof Error ? err.stack ?? err.message : String(err) }));
});
