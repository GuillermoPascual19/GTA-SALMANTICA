import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { keyOf, splitZones } from '../../../src/build/zones';
import { buildBlocks, prepareBlocks, prepareCity } from '../../../src/city';
import { Collider } from '../../../src/physics';
import { Sight, type Block } from '../../../src/sight';
import { splitMesh, tileKey } from '../../../src/tiling';
import type { Building, City } from '../../../src/types';

const TILE = 220;
/** Manzanas de dos casas pegadas, cada 45 m; algunas caen a caballo entre dos baldosas. */
const houses = Array.from({ length: 24 * 24 }, (_, i): Building => {
  const k = Math.floor(i / 2), x = (k % 24) * 45 - 540 + (i % 2) * 12, z = Math.floor(k / 24) * 90 - 540;
  return { r: [x, z, x + 12, z, x + 12, z + 14, x, z + 14], holes: [], h: 8 + (k % 5) * 3, m: 0, c: null, p: 2 + (k % 5) };
});
const city = { meta: { halfSize: 700 }, roads: [], plazas: [], buildings: houses, water: [], rivers: [], green: [], places: [], landmarks: [] } as unknown as City;

describe('la ciudad por zonas (src/build/zones.ts)', () => {
  const decks = prepareCity(city), blocks = prepareBlocks(city), zones = splitZones(blocks.solids, 0, 0, TILE);

  it('cada edificio es de una zona y solo de una, y cada baldosa también', () => {
    const keys = zones.flatMap((z) => [...z.owns]), tiles = zones.flatMap((z) => [...z.tiles]);
    expect(zones.length).toBeGreaterThan(4);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(keys)).toEqual(new Set(blocks.solids.map(keyOf)));
    expect(new Set(tiles).size).toBe(tiles.length);
  });

  it('la primera es la de alrededor de la salida, y es una parte pequeña', () => {
    expect(zones[0].tiles.has(tileKey(1, 1, TILE))).toBe(true);
    expect(zones[0].owns.size).toBeLessThan(houses.length * 0.3);
    const far = splitZones(blocks.solids, 400, 400, TILE);
    expect(far[0].tiles.has(tileKey(400, 400, TILE))).toBe(true);
  });

  it('por partes sale lo mismo que de una vez: ni falta ni se repite nada', () => {
    const count = (group: THREE.Group, into: Record<string, number> = {}) => {
      for (const m of group.children as THREE.Mesh[]) into[m.name] = (into[m.name] ?? 0) + m.geometry.getAttribute('position').count;
      return into;
    };
    const whole = new THREE.Group(), all = buildBlocks(city, decks, blocks, [], whole), parts: Record<string, number> = {};
    let walls = 0, tall = 0;
    zones.forEach((zone, i) => {
      const g = new THREE.Group(), b = buildBlocks(city, decks, blocks, [], g, zone, i === 0);
      count(g, parts);
      walls += b.walls.length;
      tall += b.blocks.length;
    });
    expect(parts).toEqual(count(whole));
    expect(walls).toBe(all.walls.length);
    expect(tall).toBe(all.blocks.length);
  }, 30000);
});

describe('zonas que llegan con la partida en marcha', () => {
  it('lo que asoma a la baldosa de otra zona se queda en la suya', () => {
    // dos triángulos: uno en la baldosa 0 y otro que se sale 5 m a la siguiente
    const pos = new Float32Array([10, 0, 10, 11, 0, 10, 10, 0, 11, 224, 0, 10, 226, 0, 10, 225, 0, 11]), attrs = () => [{ name: 'position', array: pos.slice(), itemSize: 3 }] as Parameters<typeof splitMesh>[0]['attrs'];
    expect(splitMesh({ attrs: attrs(), side: TILE, facing: false })).toHaveLength(2);
    expect(splitMesh({ attrs: attrs(), side: TILE, facing: false, within: new Set([tileKey(10, 10, TILE)]) })).toHaveLength(1);
  });

  it('sus muros y lo que tapan cuentan desde que llegan', () => {
    const wall = { ax: 5, az: -5, bx: 5, bz: 5 }, c = new Collider([]), stop = (k: Collider) => { const p = { x: 4.8, z: 0 }; k.resolve(p, 0.35); return p.x; };
    expect(stop(c)).toBe(4.8);
    c.add([wall]);
    expect(stop(c)).toBe(stop(new Collider([wall])));
    expect(stop(c)).toBeLessThan(4.7);

    const b = (x: number): Block => ({ r: [x - 20, 10, x + 20, 10, x + 20, 30, x - 20, 30], holes: [], top: 15 }), eye = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 1200);
    eye.position.set(0, 2, 0);
    eye.lookAt(0, 2, 50);
    eye.updateMatrixWorld();
    const late = new Sight([b(100)], 400), box = new THREE.Box3(new THREE.Vector3(-1, 1, 79), new THREE.Vector3(1, 3, 81));
    late.update(eye);
    expect(late.box(box)).toBe(true);
    late.add([b(0)]);
    late.update(eye);
    expect(late.box(box)).toBe(false);
  });
});
