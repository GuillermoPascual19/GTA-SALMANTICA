import * as THREE from 'three';
import { polygonize } from './human';
import type { Building, City, Flat, Paving, Road } from './types';
import * as tex from './textures';
import { balconyMesh } from './balconies';
import { lit } from './light';
import { bridgeDecks, type Deck } from './bridges';
import { centroidOf, distToRing, facing, outsetRing, outsideOf, pointInRing, ringBounds, signedArea, simplifyRing } from './geometry';
import { Builder, hash, pick, quad, setDrapeLimit, shade } from './build/builder';
import { box, Frame } from './build/frame';
import { lineMark, roadMarkings } from './markings';
import { keyOf, type Zone } from './build/zones';
import { zebraSigns } from './roadSigns';
import { bridgeArches, genericEntrance, LANDMARKS, NOT_BUILDINGS, propAt } from './build/landmarks';
import { Dresser, floorPlan } from './build/facade';
import { markDetail, markFacing } from './cityLod';
import { parseFicha, WALLS } from './build/ficha';
import { defaultFicha, RED_BRICK, STONE } from './build/looks';
import { openingsAtlas } from './build/openings';
import { barrierWall } from './build/barriers';
import { buildPlazaMayor, isPlazaMayorWing, plazaMayorBands } from './build/plazaMayor';
import { hipRoof, orientedBox, shapedRoof } from './build/roofs';
import { roofTerrace, windowAt } from './build/kit';
import { PhotoWalls } from './build/photos';
import { ShopSigns } from './build/shops';
import { Signs } from './build/signs';
import { stairs } from './build/stairs';
import { Site, type Paints, type Solid } from './build/site';
import type { Block } from './sight';
import { cloisterWall, dressWall, marketWall, styleOf } from './build/styles';
import { mergeColored } from './meshes';
import type { Wall } from './physics';
import { CAR_ROADS, CarriagewayIndex } from './roads';
import { SpatialGrid } from './spatialGrid';
import { groundY, minGroundOnRing, hasTerrain, setWalkSurface, groundDetail, groundNormal, terrainGrid } from './terrain';
import { setWater } from './water';

// Paleta original: piedra dorada de Villamayor, teja y asfalto cálido.
const ROOF_OLD = ['#bf7a5c', '#b26f54', '#c98663', '#a8705a'];
const ROOF_NEW = ['#a29e97', '#afaaa1', '#96928b', '#bf7a5c'];
const ROOF_TILE = new Set([...ROOF_OLD, '#bf7a5c']);

/** Una foto ya trae sus sombras: con la luz del juego encima saldría más oscura que los muros vecinos. */
const PHOTO_GAIN = 1.45;

/** Granito del suelo del casco, metros por repetición de su textura y radio del casco. */
const SLAB = '#d6d1c7', SLAB_M = 2.8, OLD_TOWN_M = 650;
/** Giro del pavimento de la Plaza Mayor y de Anaya (rad), y el recinto de Anaya con el costado norte de la Catedral. */
const MAYOR_TURN = 0.27, ANAYA_TURN = 0.57;
const ANAYA = { r: [-190, 360, -106, 430, -135, 462, -236, 462, -214, 410], holes: [] };
const PAVED_WALK = new Set(['pedestrian', 'footway', 'steps', 'living_street']);

/** Lado de las baldosas del suelo (m): son muchas capas con pocos vértices, y más pequeñas multiplicaban las llamadas de dibujo desde el aire. */
const FLAT_TILE_M = 400;

/** Altura de cada capa del suelo (evita parpadeos entre superficies). */
const FLAT_Y = {
  green: 0.02, water: 0.03, plaza: 0.08, sidewalk: 0.1, walkway: 0.11, curb: 0.115, road: 0.12, marking: 0.145, bridge: 0.9,
};
export const Y = { ...FLAT_Y };
/**
 * Con relieve, cada capa se trocea por su cuenta y puede desviarse unos milímetros del suelo
 * entre vértices: se separan más las capas para que no se pisen.
 */
function setLayerGaps(terrain: boolean) {
  for (const k of Object.keys(FLAT_Y) as (keyof typeof FLAT_Y)[]) Y[k] = k === 'bridge' || !terrain ? FLAT_Y[k] : FLAT_Y[k] * 2.5;
}

/** Cinta de ancho w a lo largo de una polilínea, con uniones en inglete limitadas. */
function ribbon(b: Builder, p: Flat, w: number, y: number, color: string, caps = true, deck?: number[]) {
  const n = p.length / 2;
  if (n < 2 || b.mute) return;
  b.absolute = !!deck;
  try {
    ribbonInner(b, p, w, y, color, caps, n, deck);
  } finally {
    b.absolute = false;
  }
}
function ribbonInner(b: Builder, p: Flat, w: number, y0: number, color: string, caps: boolean, n: number, deck?: number[]) {
  const half = w / 2;
  const left: number[][] = [];
  const right: number[][] = [];
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    const px = i > 0 ? p[i * 2 - 2] : x, pz = i > 0 ? p[i * 2 - 1] : z;
    const nx = i < n - 1 ? p[i * 2 + 2] : x, nz = i < n - 1 ? p[i * 2 + 3] : z;
    let d1x = x - px, d1z = z - pz, d2x = nx - x, d2z = nz - z;
    const l1 = Math.hypot(d1x, d1z) || 1, l2 = Math.hypot(d2x, d2z) || 1;
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    if (i === 0) { d1x = d2x; d1z = d2z; }
    if (i === n - 1) { d2x = d1x; d2z = d1z; }
    let tx = d1x + d2x, tz = d1z + d2z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const cos = Math.max(0.4, tx * d2x + tz * d2z);
    const ox = -tz * (half / cos), oz = tx * (half / cos);
    const y = y0 + (deck ? deck[i] : 0);
    left.push([x + ox, y, z + oz]);
    right.push([x - ox, y, z - oz]);
  }
  for (let i = 0; i < n - 1; i++) {
    b.tri(left[i], left[i + 1], right[i], [0, 1, 0], color);
    b.tri(right[i], left[i + 1], right[i + 1], [0, 1, 0], color);
  }
  if (!caps) return;
  // remate octogonal en cada extremo para tapar huecos en los cruces
  for (const i of [0, n - 1]) {
    const x = p[i * 2], z = p[i * 2 + 1];
    const y = y0 + (deck ? deck[i] : 0);
    const pts: number[][] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      pts.push([x + Math.cos(a) * half, y, z + Math.sin(a) * half]);
    }
    for (let k = 1; k < 7; k++) b.tri(pts[0], pts[k + 1], pts[k], [0, 1, 0], color);
  }
}

export type WallSeg = Wall;

export interface CityMeshes {
  group: THREE.Group;
  walls: WallSeg[];
  /** Lo que tapa la vista: los edificios que llegan al suelo, hasta el alero. */
  blocks: Block[];
  stats: { roads: number; buildings: number; triangles: number; trees: number; lamps: number; shops: { placed: number; lost: number; full: number } };
}

/** Capas del suelo, repartidas para que varios hilos tarden parecido. */
export const GROUND = ['tierra', 'pavimento', 'verde', 'plano', 'adoquin', 'losa', 'damero', 'anaya', 'acera', 'bordillo', 'asfalto', 'pasos', 'pretiles'] as const;
export type GroundLayer = (typeof GROUND)[number];

/**
 * Un trozo de ciudad, para construirla por partes en varios hilos (city.worker.ts): unas capas del suelo, o los edificios
 * de una zona. `works`: también la Plaza Mayor, los puentes, las murallas, los muros y las estatuas, que no son de ninguna.
 */
export type Portion = { ground: readonly GroundLayer[] } | { zone: Zone; works?: boolean };

/** Lo que hace falta antes de pisar o construir nada: separación de las capas, puentes y agua. Cada hilo prepara lo suyo. */
export function prepareCity(city: City) {
  setLayerGaps(hasTerrain());
  // dónde pisan coches y peatones: suelo, o tablero en los puentes
  const decks = bridgeDecks(city.roads, Y.bridge, hasTerrain());
  setWalkSurface([...decks].map(([r, d]) => ({ p: d.p, w: r.w, deck: d.deck })), Y.walkway, Y.water);
  setWater(city.water, city.rivers, city.meta.halfSize * 1.5);
  setDrapeLimit(city.meta.halfSize * 1.5);
  return decks;
}
type Decks = ReturnType<typeof prepareCity>;

/** La ciudad entera en este hilo. */
export function buildCity(city: City, atlases: readonly NonNullable<tex.FacadeAtlas>[] = []): CityMeshes {
  const decks = prepareCity(city), group = new THREE.Group();
  buildGround(city, decks, group);
  const { walls, blocks, shops } = buildBlocks(city, decks, prepareBlocks(city), atlases, group);
  const plants = plantCity(city);
  group.add(...plants.meshes);
  let triangles = 0;
  group.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) triangles += (o.geometry.getAttribute('position').count / 3) * o.count;
    else if (o instanceof THREE.Mesh) triangles += (o.geometry.getAttribute('position').count / 3) | 0;
  });
  return {
    group, walls, blocks,
    stats: { roads: city.roads.length, buildings: city.buildings.length, triangles: Math.round(triangles), trees: plants.trees, lamps: plants.lamps, shops },
  };
}

/** Suelo, calles y aceras. `only`: nada más que esas capas. */
export function buildGround(city: City, decks: Decks, group: THREE.Group, only: readonly GroundLayer[] = GROUND) {
  const half = city.meta.halfSize, on = (k: GroundLayer) => only.includes(k);
  const layer = (k: GroundLayer, uv: number, turn = 0) => { const b = new Builder(uv, true, turn); b.mute = !on(k); return b; };

  // ---- suelo base: tierra y césped seco ----
  const grassTex = tex.grass();
  // Con relieve, un vértice en cada nodo de la rejilla del MDT: con celdas más grandes los triángulos del
  // suelo cortaban las cuestas en cuerda y el césped asomaba por calzadas y aceras.
  const tg = terrainGrid(), base = on('tierra') || on('pavimento');
  const cells = tg ? Math.ceil((half * 3) / tg.step / 2) * 2 : 1;
  const groundGeo = new THREE.PlaneGeometry(tg ? cells * tg.step : half * 3, tg ? cells * tg.step : half * 3, base ? cells : 1, base ? cells : 1);
  groundGeo.rotateX(-Math.PI / 2);
  if (tg) {
    // alineada con los nodos de la rejilla (el centro del plano cae en un nodo)
    const ox = tg.x0 + Math.round(-tg.x0 / tg.step) * tg.step, oz = tg.z0 + Math.round(-tg.z0 / tg.step) * tg.step;
    groundGeo.translate(ox, 0, oz);
  }
  if (tg && base) {
    const gp = groundGeo.getAttribute('position') as THREE.BufferAttribute;
    // un poco por debajo para que césped y calles no parpadeen con él
    for (let i = 0; i < gp.count; i++) gp.setY(i, groundY(gp.getX(i), gp.getZ(i)) - 0.05);
    groundGeo.computeVertexNormals();
  }
  const gUV = groundGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < gUV.count; i++) gUV.setXY(i, (gUV.getX(i) * (half * 3)) / 10, (gUV.getY(i) * (half * 3)) / 10);
  if (on('tierra')) {
  const ground = new THREE.Mesh(tg ? refineGround(groundGeo, cells) : groundGeo, new THREE.MeshLambertMaterial({ color: '#c2b38f', map: grassTex }));
  ground.receiveShadow = true;
  ground.name = 'ground';
  ground.userData.tile = FLAT_TILE_M;
  group.add(ground);
  }

  const flagstones = tex.flagstones();
  if (tg && on('pavimento')) {
    // en el casco la losa va de fachada a fachada; en el ensanche, baldosa
    for (const old of [true, false]) {
      const paved = pavedGround(groundGeo, cells, city, old);
      if (!paved) continue;
      const m = new THREE.Mesh(paved, new THREE.MeshLambertMaterial(old ? { color: SLAB, map: flagstones } : { color: '#e2d6bf', map: tex.sidewalk() }));
      m.receiveShadow = true;
      m.name = 'paved';
      m.userData.tile = FLAT_TILE_M;
      group.add(m);
    }
  }

  // ---- superficies: cada una con su textura ----
  const green = layer('verde', 6);
  const plain = layer('plano', 0); // agua, marcas viales
  const cobble = layer('adoquin', 2.4);
  const slab = layer('losa', SLAB_M);
  const checker = layer('damero', 5.4, MAYOR_TURN);
  const panels = layer('anaya', 6, ANAYA_TURN);
  const side = layer('acera', 2);
  const asphalt = layer('asfalto', 8);
  const curb = layer('bordillo', 0);

  // los parterres de Anaya van algo más altos: debajo tienen el enlosado, no tierra
  const lawnY = (r: Flat) => pointInRing(r[0], r[1], ANAYA.r) ? Y.green + 0.06 : Y.green;
  for (const g of city.green) green.flatPoly(g, lawnY(g.r), g.k === 'forest' || g.k === 'wood' ? '#7f9a5c' : g.k === 'pitch' ? '#9fbf7a' : '#a6bf78');
  for (const w of city.water) plain.flatPoly(w, Y.water, '#3f6f7a');
  if (city.water.length === 0) for (const r of city.rivers) ribbon(plain, r.p, 60, Y.water, '#3f6f7a');
  const soft = (s?: Paving): [Builder, string] => s === 'a' ? [cobble, '#ffffff'] : s === 'f' ? [asphalt, '#a5a29c'] : s === 't' ? [plain, '#b49c74'] : [slab, SLAB];
  const real = city.buildings.some(isPlazaMayorWing); // la ciudad de verdad, no la sintética
  for (const p of city.plazas) {
    const [b, c] = real && p.n === 'Plaza Mayor' ? [checker, '#ffffff'] as const : real && p.n === 'Plaza Juan XXIII' ? [panels, '#ffffff'] as const : soft(p.s);
    b.flatPoly(p, Y.plaza, c);
  }
  const patterned = [...city.plazas.map((p) => p.r), ...(real ? [ANAYA.r] : [])];
  if (real) {
    for (const q of plazaMayorBands()) slab.flatPoly(q, Y.plaza + 0.035, '#e6ded2');
    panels.flatPoly(ANAYA, Y.green * 0.5, '#ffffff'); // bajo los parterres
  }

  const sorted = [...city.roads].filter((r) => !r.tu).sort((a, b) => order(a) - order(b));
  for (const r of sorted) {
    // los puentes no siguen el cauce: van a la altura de su tablero (ya incluye la rampa de acceso)
    const bd = r.b ? decks.get(r) : undefined;
    const p = bd ? bd.p : r.p, deck = bd?.deck;
    if (CAR_ROADS.has(r.k) && r.k !== 'living_street') {
      if (r.k !== 'service') ribbon(side, p, r.w + 6, Y.sidewalk, '#ffffff', true, deck);
      ribbon(curb, p, r.w + 0.5, Y.curb, '#d9d4c9', true, deck);
      if (r.s === 'a' || r.s === 'l') ribbon(r.s === 'a' ? cobble : slab, p, r.w, Y.road, r.s === 'a' ? '#d9d4cb' : SLAB, true, deck);
      // el asfalto, 8 mm por encima: donde se encuentra con un adoquinado se veían triángulos de los dos
      else ribbon(asphalt, p, r.w, Y.road + 0.008, r.k === 'service' ? '#9a9894' : '#7d7c7a', true, deck);
    } else if (PAVED_WALK.has(r.k)) {
      // dentro de una plaza el dibujo del suelo es el de la plaza
      const [b, c] = soft(r.s);
      for (const q of deck || r.k === 'steps' ? [p] : outsideOf(p, patterned)) ribbon(b, q, r.w, Y.walkway, r.k === 'steps' ? shade(c, 0.9) : c, true, deck);
    } else {
      ribbon(plain, p, r.w, Y.walkway, r.k === 'cycleway' ? '#8c5a52' : '#b49c74', true, deck);
    }
  }
  // canalillos de piedra oscura a lo largo de las calles peatonales del casco (Rúa, Toro, Zamora…)
  for (const r of city.roads) {
    if (r.k !== 'pedestrian' || r.s !== 'l' || !/r[uú]a mayor|calle toro|calle de zamora/i.test(r.n ?? '') || r.b || r.tu || Math.hypot(r.p[0], r.p[1]) > OLD_TOWN_M) continue;
    for (const q of outsideOf(r.p, patterned)) for (const off of [-1.7, 1.7]) lineMark(plain, q, Y.walkway + 0.02, off, 1, 0, 0.08, '#77756f');
  }
  if (on('plano')) roadMarkings(plain, city, Y.marking, (r) => (r.b ? decks.get(r) : undefined) ?? { p: r.p });
  // sin pasos de cebra no hay nada que añadir: add() sin argumentos es un error de three.js
  if (on('pasos')) for (const m of zebraSigns(city)) group.add(m);

  // rejillas enrasadas de los aparcamientos: sin volumen ni muros de colisión
  for (const [x, z] of city.vents ?? []) {
    ribbon(plain, [x - 0.62, z - 0.19, x + 0.62, z + 0.19], 0.82, Y.marking, '#555452', false);
    for (let i = -4; i <= 4; i++) {
      const u = x + i * 0.13, v = z + i * 0.04;
      ribbon(plain, [u - 0.1, v + 0.32, u + 0.1, v - 0.32], 0.07, Y.marking + 0.006, '#262625', false);
    }
  }

  const add = (b: Builder, mat: THREE.Material, name: string) => addFlat(group, b, mat, name);
  add(green, new THREE.MeshLambertMaterial({ vertexColors: true, map: grassTex }), 'green');
  add(plain, new THREE.MeshLambertMaterial({ vertexColors: true }), 'plain');
  add(cobble, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.cobble() }), 'cobble');
  add(slab, new THREE.MeshLambertMaterial({ vertexColors: true, map: flagstones }), 'slab');
  add(checker, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.checkerSlabs() }), 'checker');
  add(panels, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.panelSlabs() }), 'panels');
  add(curb, new THREE.MeshLambertMaterial({ vertexColors: true }), 'curb');
  add(asphalt, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.asphalt() }), 'asphalt');
  add(side, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.sidewalk() }), 'sidewalk');

  // ---- puentes: pretiles de piedra ----
  const rail = new Builder();
  if (on('pretiles')) for (const [r, d] of decks) parapets(rail, r, d);
  if (!rail.empty) {
    const m = new THREE.Mesh(rail.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }

}

function addFlat(group: THREE.Group, b: Builder, mat: THREE.Material, name: string) {
  if (b.empty) return;
  const m = new THREE.Mesh(b.build(), mat);
  m.receiveShadow = true;
  m.name = name;
  m.userData.tile = FLAT_TILE_M;
  group.add(m);
}

/** Los volúmenes de los edificios, listos para construir cualquier zona. */
export function prepareBlocks(city: City) {
  const mayor = city.plazas.some((p) => p.n && /^plaza mayor$/i.test(p.n)), hasWings = mayor && city.buildings.some(isPlazaMayorWing);
  return { hasWings, solids: prepareSolids(hasWings ? city.buildings.filter((b) => !isPlazaMayorWing(b)) : city.buildings) };
}

/** Edificios y lo que los acompaña. Con `zone`, solo los suyos: los demás cuentan como vecinos, pero no se dibujan. */
export function buildBlocks(
  city: City, decks: Decks, { hasWings, solids }: ReturnType<typeof prepareBlocks>, atlases: readonly NonNullable<tex.FacadeAtlas>[], group: THREE.Group, zone?: Zone, works = true,
) {
  const side = new Builder(2, true);
  // ---- edificios ----
  // Una malla por material (fachada, paño ciego, tejado): pocas llamadas de dibujo
  // aunque haya miles de edificios. El color de cada edificio va por vértice.
  const openings = new Builder();
  const fine = { trim: new Builder(), holes: new Builder() }; // solo se dibuja de cerca
  // en estas plazas universitarias los bajos son ventanas con reja, no comercios
  const quiet = city.plazas.filter((p) => p.n && /patio de escuelas|juan xxiii/i.test(p.n)).map((p) => p.r);
  const plasterB = new Builder();
  const paints: Paints = {
    stone: new Builder(), trim: new Builder(), carved: new Builder(), plain: new Builder(), brick: new Builder(), plaster: plasterB, tiles: new Builder(2), roof: new Builder(4),
  };
  const { stone: ashlarB, tiles, roof: flatRoofs } = paints;
  const walls: WallSeg[] = [];
  const site = new Site(solids, city.roads, paints);

  const shopSigns = new ShopSigns();
  const photos = new PhotoWalls(atlases);
  const dresser = new Dresser(site, paints, openings, fine, shopSigns, photos);
  // las partes de un mismo edificio del Catastro comparten ficha y se visten juntas
  const ordinary = new Map<number, { parts: Solid[]; ficha: ReturnType<typeof parseFicha>; old: boolean; ghost: boolean }>();
  solids.forEach((s, idx) => {
    const { bd, outer, holes, g0, y0, eave, top } = s;
    // Las partes de un mismo edificio del Catastro comparten aspecto
    const i = keyOf(s, idx), ghost = zone !== undefined && !zone.owns.has(i);
    if (ghost && !zone!.near.has(i)) return;
    const old = Math.hypot(...centroidOf(bd.r)) < OLD_TOWN_M;
    const style = styleOf(bd);
    const singular = style !== null;
    const ficha = ordinary.get(i)?.ficha ?? (bd.f ? parseFicha(bd.f) : defaultFicha(bd, old, i));
    const wall = WALLS[ficha.wall];
    const brickWall = style === 'market' || (singular && BRICK_BUILT.test(s.name));
    const wallColor = brickWall ? RED_BRICK : singular ? stoneOf(s.name) : (bd.f ? null : validColor(bd.c)) ?? pick(wall.colors, i * 7 + 1);
    const matOf = { stone: ashlarB, brick: paints.brick, plaster: plasterB };
    const blind = brickWall ? paints.brick : singular ? ashlarB : matOf[wall.mat];
    const height = eave - y0;
    const grounded = y0 < g0 + 1;
    if (!singular) {
      const own = ordinary.get(i);
      if (own) own.parts.push(s);
      else {
        // en las plazas universitarias los bajos son ventanas con reja, no comercios
        const calm = !bd.f && quiet.some((q) => bd.r.some((_, k) => k % 2 === 0 && distToRing(bd.r[k], bd.r[k + 1], q) < 3));
        ordinary.set(i, { parts: [s], ficha: calm ? { ...ficha, ground: ficha.ground.replace(/[cC]/g, 'v') } : ficha, old, ghost });
      }
    }
    if (ghost) return;
    const plan = floorPlan(height, bd.p ?? 0, ficha.ground);
    const low = !singular && grounded && plan.n > 0 ? plan.low : 0;
    const lowWall = ficha.groundWall && WALLS[ficha.groundWall];
    // oscurecimiento en la base de cada tramo de muro (ver extrude): más en el casco, de calles estrechas
    const base = grounded ? (old ? 0.72 : 0.78) : 0.92;
    const area = Math.abs(signedArea(outer));
    for (const ring of [outer, ...holes]) {
      // las medianeras tapadas por el vecino no se ven: ni se construyen ni gastan GPU
      const hidden = (e: number) => site.visibleFrom(Frame.ofEdge(ring, e, y0), s) >= eave - 0.05;
      if (low && lowWall) {
        extrude(matOf[lowWall.mat], ring, y0, y0 + low, pick(lowWall.colors, i * 7 + 1), base, hidden, photos);
        extrude(blind, ring, y0 + low, eave, wallColor, 0.9, hidden, photos);
      } else extrude(blind, ring, y0, eave, wallColor, base, hidden, photos);
      if (y0 < g0 + 2) collectWalls(walls, ring);
    }
    // Relieve de fachada: cornisa (o alero) bajo el tejado e imposta sobre la planta baja.
    // El tejado se extiende hasta el borde de la cornisa y hace de cara superior.
    const recipe = LANDMARKS.find((l) => l.of.test(s.name));
    const front = recipe?.span && spanFrame(recipe.span, [s]).f;
    // el cuerpo pegado a una portada de receta no lleva cornisa: asomaría a través de ella
    const masked = !!front && site.faces(s).some((f) => behind(f.f, front));
    let roofRing = outer;
    let roofHoles = holes;
    const solid = singular || old;
    if (height >= 6 && area > 25 && !(masked && area < 200)) {
      const trim = solid ? shade(wallColor, 1.06) : shade(wallColor, 0.97);
      const depth = solid ? 0.45 : 0.25;
      const h = singular ? 0.6 : solid ? 0.5 : 0.3;
      const mould = singular ? ashlarB : blind;
      roofRing = outsetRing(outer, depth);
      cornice(mould, outer, roofRing, eave, h, trim);
      // patios grandes (no los patinillos de luces) también llevan cornisa
      roofHoles = holes.map((r) => {
        if (Math.abs(signedArea(r)) < 150) return r;
        const o = outsetRing(r, depth);
        cornice(mould, r, o, eave, h, trim);
        return o;
      });
    }
    const dressed = paints.stone.pos.length;
    const bare = typeof recipe?.bare === 'function' ? recipe.bare(s) : recipe?.bare;
    if (style && !bare) for (const f of site.faces(s)) {
      if (front && behind(f.f, front)) continue; // lo tapa la portada de la receta
      if (photos.covers(f.f, f.from, f.h)) continue; // la foto ya trae sus ventanas y molduras
      if (style === 'market') marketWall(paints, f);
      else if (f.hole && area > 500 && f.f.len > 6 && style !== 'church' && style !== 'gothic' && (style !== 'civic' || old)) cloisterWall(paints, f, wallColor, style === 'convent');
      else dressWall(paints, f, style, wallColor, hash(i) * 1e6 | 0);
    }
    sliceWalls(walls, paints.stone, dressed); // contrafuertes y pilares

    // ---- cubierta ----
    const rise = top - eave;
    const roof = roofLook(bd, singular, wallColor, pick(old ? ROOF_OLD : ROOF_NEW, i * 13 + 5), area);
    const roofB = roof.mat === 'tile' ? tiles : roof.mat === 'stone' ? ashlarB : flatRoofs;
    if (shapedRoof(roofB, blind, bd.rs, roofRing, roofHoles, eave, rise, roof.color, wallColor, bd.ra === 1)) return;
    const roofPoly = { r: roofRing, holes: roofHoles };
    if (roof.mat === 'tile') {
      const wide = singular && rise > 0.5;
      if (!hipRoof(tiles, roofRing, roofHoles, eave, roof.color, wide ? 14 : 5, wide ? rise : undefined)) {
        tiles.flatPoly(roofPoly, eave, roof.color);
        // huella muy quebrada: los faldones salen de un contorno más sencillo, metido un poco para no asomar
        if (wide) hipRoof(tiles, outsetRing(facing(simplifyRing(outer, 2.5), false), -0.6), holes.filter((r) => Math.abs(signedArea(r)) > 60), eave, roof.color, 14, rise);
      }
    } else {
      roofB.flatPoly(roofPoly, eave, roof.color);
      if (!singular && !bd.part && height >= 6) roofTop(blind, flatRoofs, outer, holes, eave, wallColor, i);
    }
  });

  const pillars = paints.stone.pos.length;
  for (const [i, { parts, ficha, old, ghost }] of ordinary) {
    dresser.dress(parts, ficha, i, old, ghost);
    const terrace = parts[0].bd.terrace;
    if (!terrace || ghost) continue;
    const f = Frame.ofEdge(terrace.edge, 0, Math.max(...parts.map(p => p.eave)));
    roofTerrace(paints.plain, f, terrace.hut);
    const { edge, paving, banner } = terrace;
    if (banner) photos.panel(f.sub(...banner).out(0.06), 0, 1.06);
    const [x, , z] = f.pt(f.len, 0, paving), [ax, , az] = f.pt(0, 0, paving);
    side.flatPoly({ r: [...edge, x, z, ax, az], holes: [] }, Y.walkway, '#e2d6bf');
  }
  addFlat(group, side, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.sidewalk() }), 'sidewalk');
  const shops = dresser.finish(city.locales ?? []);
  sliceWalls(walls, paints.stone, pillars); // pilares de los soportales

  // ---- lo que hace reconocible cada edificio: recetas, portadas y rótulos ----
  if (works) {
    if (hasWings) buildPlazaMayor(paints, walls);
    for (const [r, d] of decks) stoneBridge(paints, r, d);
  }
  const signs = new Signs();
  const added = paints.stone.pos.length; // desde aquí, piezas que sobresalen de los muros
  for (const name of site.names()) {
    const group = site.group(name);
    if (zone && !zone.owns.has(keyOf(group[0], solids.indexOf(group[0])))) continue;
    const recipe = LANDMARKS.find((l) => l.of.test(name));
    const style = styleOf(group[0].bd);
    const color = stoneOf(name);
    const main = recipe?.span ? spanFrame(recipe.span, group) : recipe?.toward ? site.facadeToward(group, ...recipe.toward) : site.mainFacade(group, recipe?.street) ?? site.mainFacade(group);
    if (main && recipe?.facade) recipe.facade(paints, main.f, main.h, color, (f, v0, v1, hole) => {
      const has = photos.covers(f, v0, v1);
      if (has && hole) photos.arched(f, v0, v1, hole);
      else if (has) photos.panel(f, v0, v1);
      return has;
    });
    else if (main && style && style !== 'market' && !recipe) genericEntrance(paints, main.f, main.h, color, style === 'church' || style === 'gothic', name.length * 131 + name.charCodeAt(0), site.clearance(main.f, group) < 8);
    for (const [ax, az, bx, bz] of recipe?.screens ?? []) {
      const { f } = spanFrame([ax, az, bx, bz], group);
      box(paints.stone, f, 0, f.len, -1, 11, -0.9, 0, color, true);
      box(paints.stone, f, 0, f.len, 10.6, 11.1, -1, 0.3, shade(color, 1.06), true);
      windowAt(paints, f, f.len / 2, 5, 1.7, 4, shade(color, 1.06), { kind: 'round', lights: 2, grille: true });
    }
    recipe?.extra?.(paints, group, site, color, (f, v0, v1) => photos.covers(f, v0, v1));
    if (!main || recipe?.plaque === null) continue;
    // letrero sobre la planta baja en los edificios corrientes; placa junto a la puerta en los monumentos
    if (recipe?.plaque) signs.add(main.f, main.f.len / 2 + recipe.plaque[0], recipe.plaque[1], name, true);
    else if (style) signs.add(main.f.sub(Math.min(main.f.len - 4, main.f.len / 2 + 3), 4), 2, 1.9, name, true);
    else signs.add(main.f, main.f.len / 2, main.h > 5 ? 4.35 : Math.max(2.2, main.h - 1), name, false);
  }
  if (works) (city.props ?? []).forEach((q, i) => {
    if (NOT_A_STATUE.test(q.n ?? '') || site.coveredTo(q.p[0], q.p[1], solids[0], Infinity) > -Infinity) return;
    propAt(paints, /ajusticiados/i.test(q.n ?? '') ? 'rollo' : q.k, q.p[0], groundY(...q.p) + Y.walkway, q.p[1], i);
  });
  sliceWalls(walls, paints.stone, added);
  if (works) for (const w of city.cityWalls ?? []) cityWall(ashlarB, w.p, w.h, walls);
  if (works) stairs(ashlarB, city.roads, Y.walkway, '#cfc6b4', walls);
  if (works) for (const [i, w] of (city.barriers ?? []).entries()) {
    const old = Math.hypot(...centroidOf(w.p)) < OLD_TOWN_M;
    barrierWall(old || w.k === 'r' ? ashlarB : plasterB, w, old ? '#cdb487' : w.k === 'r' ? '#bdb5a6' : pick(['#d9cfbd', '#cfc6b6', '#d8c3a0'], i), walls, photos);
  }

  const mk = (b: Builder, map: THREE.Texture, shadow = true, normalMap: THREE.Texture | null = null, gain = 1) => {
    if (b.empty) return;
    const m = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true, map, normalMap }));
    m.material.color.setScalar(gain);
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.name = 'buildings';
    markFacing(m);
    if (b === fine.trim) markDetail(m);
    group.add(m);
  };
  if (!openings.empty) {
    // huecos y barandillas: recortados por transparencia y por delante del muro también de lejos
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true, map: openingsAtlas(), alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    mat.defines = { VIDRIO: '' }; // ver light.ts
    for (const b of [openings, fine.holes]) {
      if (b.empty) continue;
      const m = new THREE.Mesh(b.build(), mat);
      m.receiveShadow = true;
      m.name = 'openings';
      markFacing(m);
      if (b === fine.holes) markDetail(m);
      group.add(m);
    }
  }
  for (const { atlas, builder } of photos.pages) mk(builder, atlas.map, true, atlas.normalMap, PHOTO_GAIN);
  const balconies = balconyMesh(photos.placed);
  if (balconies) group.add(balconies);
  const ashlar = tex.ashlar();
  mk(ashlarB, ashlar);
  mk(paints.trim, ashlar, false);
  mk(fine.trim, ashlar, false);
  if (!paints.carved.empty) mk(paints.carved, tex.carving(), false);
  mk(plasterB, tex.plaster());
  mk(paints.brick, tex.brickWall());
  if (!paints.plain.empty) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), m = new THREE.Mesh(paints.plain.build(), mat);
    mat.defines = { VIDRIO: '' };
    m.receiveShadow = true; // barrotes y vidrios: su sombra no se aprecia y duplicaría el coste
    m.name = 'details';
    group.add(m);
  }
  const names = shopSigns.build();
  if (names) group.add(names);
  const plates = signs.build();
  if (plates) {
    const m = new THREE.Mesh(plates.geometry, new THREE.MeshLambertMaterial({ vertexColors: true, map: plates.map }));
    m.name = 'signs';
    group.add(m);
  }
  mk(tiles, tex.roofTiles());
  mk(flatRoofs, tex.flatRoof());

  return {
    walls, shops,
    blocks: solids.filter((s, i) => s.y0 < s.g0 + 1 && (!zone || zone.owns.has(keyOf(s, i)))).map((s): Block => ({ r: s.outer, holes: s.holes, top: s.eave })),
  };
}

/** Árboles y farolas: son pocas mallas repetidas, y hay que tenerlos en el hilo principal para chocar con ellos. */
export function plantCity(city: City) {
  const inside = insideBuilding(city.buildings);
  const trees = plantTrees(city, new CarriagewayIndex(city.roads, 0.4), inside), lamps = streetLamps(city, inside);
  return { meshes: [trees.mesh, ...lamps.meshes], trees: trees.count, lamps: lamps.count };
}

/**
 * Pavimento entre edificios: en la ciudad lo que queda entre una fachada y la calle es acera o patio, no césped. Son
 * las celdas del suelo base que tocan un edificio (o quedan a menos de 8 m), levantadas 3 cm sobre la tierra; parques
 * y calles van en capas superiores y las tapan.
 */
/** Los triángulos de una celda del relieve partida en k×k, con la misma diagonal que PlaneGeometry. */
function subCells(x: number, z: number, step: number, k: number, put: (x: number, z: number) => void) {
  const s = step / k;
  for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) {
    const [u0, u1, w0, w1] = [x + a * s, x + (a + 1) * s, z + b * s, z + (b + 1) * s];
    put(u0, w0); put(u0, w1); put(u1, w0);
    put(u0, w1); put(u1, w1); put(u1, w0);
  }
}

/** Suelo base con las celdas de los cortados partidas: si no, el escalón saldría como una ladera de 8 m. */
function refineGround(g: THREE.PlaneGeometry, cells: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute, nor = g.getAttribute('normal') as THREE.BufferAttribute, uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const x0 = pos.getX(0), z0 = pos.getZ(0), step = pos.getX(1) - x0;
  const P = Array.from(pos.array), N = Array.from(nor.array), U = Array.from(uv.array), index: number[] = [];
  const du = (uv.getX(1) - uv.getX(0)) / step, dv = (uv.getY(cells + 1) - uv.getY(0)) / step;
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const a = j * (cells + 1) + i, k = groundDetail(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step);
    if (k === 1) { index.push(a, a + cells + 1, a + 1, a + cells + 1, a + cells + 2, a + 1); continue; }
    subCells(x0 + i * step, z0 + j * step, step, k, (x, z) => {
      index.push(P.length / 3);
      P.push(x, groundY(x, z) - 0.05, z);
      N.push(...groundNormal(x, z));
      U.push(uv.getX(0) + (x - x0) * du, uv.getY(0) + (z - z0) * dv);
    });
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  out.setIndex(index);
  return out;
}

function pavedGround(ground: THREE.PlaneGeometry, cells: number, city: City, old: boolean) {
  const pos = ground.getAttribute('position') as THREE.BufferAttribute;
  const x0 = pos.getX(0), z0 = pos.getZ(0), step = pos.getX(1) - x0;
  const near = new Uint8Array(cells * cells);
  for (const b of city.buildings) {
    if (Math.abs(signedArea(b.r)) < 30) continue;
    const q = ringBounds(b.r);
    const at = (v: number, o: number) => Math.max(0, Math.min(cells - 1, Math.floor((v - o) / step)));
    for (let j = at(q.z0 - 8, z0); j <= at(q.z1 + 8, z0); j++) near.fill(1, j * cells + at(q.x0 - 8, x0), j * cells + at(q.x1 + 8, x0) + 1);
  }
  const P: number[] = [], U: number[] = [];
  const v = (i: number, j: number) => {
    const k = j * (cells + 1) + i;
    P.push(pos.getX(k), pos.getY(k) + 0.03, pos.getZ(k));
    const m = old ? SLAB_M : 2;
    U.push(pos.getX(k) / m, -pos.getZ(k) / m);
  };
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    if (!near[j * cells + i] || Math.hypot(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step) < OLD_TOWN_M !== old) continue;
    // misma diagonal que PlaneGeometry: si no, el suelo asomaría por las cuestas
    // un talud no se pavimenta: se queda en hierba
    const q = j * (cells + 1) + i, ys = [q, q + 1, q + cells + 1, q + cells + 2].map((c) => pos.getY(c));
    if (Math.max(...ys) - Math.min(...ys) > step * 0.3) continue;
    const k = groundDetail(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step);
    if (k === 1) {
      v(i, j); v(i, j + 1); v(i + 1, j);
      v(i, j + 1); v(i + 1, j + 1); v(i + 1, j);
    } else subCells(x0 + i * step, z0 + j * step, step, k, (x, z) => {
      P.push(x, groundY(x, z) - 0.02, z);
      const m = old ? SLAB_M : 2;
      U.push(x / m, -z / m);
    });
  }
  if (!P.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  return g;
}

function validColor(c: string | null | undefined) {
  if (!c) return null;
  if (/^#?[0-9a-f]{6}$/i.test(c) || /^#?[0-9a-f]{3}$/i.test(c)) return c.startsWith('#') ? c : '#' + c;
  return null;
}
/** Piedra de Villamayor de un edificio singular: el mismo tono para todas sus partes. */
const stoneOf = (name: string) => STONE[(name.length * 7 + (name.charCodeAt(1) || 0)) % STONE.length];

/** Nodos de OSM marcados como monumento que no son una figura en la calle. */
const NOT_A_STATUE = /fachada|cueva|galería|camino|puerta|escudo/i;

/** Marco de una fachada dada por sus dos extremos, apoyado en el suelo de la calle. */
function spanFrame([ax, az, bx, bz]: [number, number, number, number], group: readonly Solid[]) {
  const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
  const y = groundY((ax + bx) / 2 + dz * 2, (az + bz) / 2 - dx * 2);
  return { f: new Frame(ax, az, dx, dz, y, len).out(0.15), h: Math.max(...group.map((s) => s.eave)) - y };
}

/** Edificios históricos de ladrillo, rarezas en la ciudad de la arenisca. */
const BRICK_BUILT = /^iglesia de santiago$/i;

/** Copa de hojas: varias masas fundidas, con bultos, más oscura por dentro y por debajo. Vértices sueltos, sin índice. */
function treeCrown() {
  const lobes = [[0, 5, 0, 1.9], [1.15, 4.3, 0.35, 1.35], [-0.95, 4.2, 0.8, 1.35], [-0.5, 4.4, -1.15, 1.4], [0.75, 5.5, -0.7, 1.3], [-0.6, 6, 0.4, 1.25], [0.5, 4, 1.15, 1.1]];
  const field = (x: number, y: number, z: number) => {
    let d = 9;
    for (const [cx, cy, cz, r] of lobes) {
      const e = Math.hypot(x - cx, y - cy, z - cz) - r, h = Math.max(0.5 - Math.abs(d - e), 0) / 0.5;
      d = Math.min(d, e) - h * h * 0.125;
    }
    return d + Math.sin(x * 4.1 + y * 1.7) * Math.sin(y * 4.6 + z) * Math.sin(z * 4.3 + x * 1.3) * 0.2;
  };
  const m = polygonize(field, [-3, 2.4, -3], [3, 7.8, 3], 0.8), out = { position: [] as number[], normal: [] as number[], color: [] as number[] };
  for (const i of m.idx) {
    const [x, y, z] = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], ny = m.nor[i * 3 + 1];
    // luz de arriba y huecos entre ramas
    const k = (0.6 + 0.2 * (ny + 1)) * (0.84 + 0.16 * Math.min(1, Math.max(0, (Math.hypot(x, (y - 4.8) * 0.9, z) - 1.6) / 1))) * (0.92 + 0.08 * Math.sin(x * 9 + z * 7) * Math.sin(y * 8));
    out.position.push(x, y, z);
    out.normal.push(m.nor[i * 3], ny, m.nor[i * 3 + 2]);
    out.color.push(k, k, k);
  }
  return out;
}

/** ¿Queda el paño a menos de 5 m por detrás del marco, dentro de su ancho? */
function behind(f: Frame, front: Frame) {
  const [x, , z] = f.pt(f.len / 2, 0, 0), rx = x - front.ax, rz = z - front.az;
  const u = rx * front.dx + rz * front.dz, d = rx * front.nx + rz * front.nz;
  return u > -0.5 && u < front.len + 0.5 && d < 1 && d > -5;
}

/** Alturas absolutas y anillos orientados a la calle de cada edificio. */
function prepareSolids(buildings: readonly Building[]): Solid[] {
  // las alturas de las partes de OSM van referidas al mismo suelo: el más alto que pisa el edificio en la calle
  const datum = new Map<string, { sum: number; n: number }>();
  for (const b of buildings) {
    if (!b.of || !b.part) continue;
    const d = datum.get(b.of) ?? { sum: 0, n: 0 };
    d.sum += minGroundOnRing(b.r); d.n++;
    datum.set(b.of, d);
  }
  const out: Solid[] = [];
  for (const bd of buildings) {
    if (bd.r.length < 6) continue;
    if (!bd.n && !bd.of && NOT_BUILDINGS.some(([x, z]) => pointInRing(x, z, bd.r))) continue;
    const own = minGroundOnRing(bd.r); // en cuesta arranca en el punto más bajo de su huella: nunca flota
    const d = bd.part && bd.of ? datum.get(bd.of) : undefined;
    const ref = d ? d.sum / d.n : own;
    const h = Math.max(bd.h, bd.m + 1);
    const top = Math.max(ref + h, own + 1);
    const y0 = bd.m > 0 ? ref + bd.m : own;
    const shaped = bd.rs !== undefined && bd.rs !== 'flat';
    const singular = styleOf(bd) !== null;
    const rise = shaped ? Math.min(bd.rh ?? defaultRise(bd), top - y0) : singular && !bd.part ? Math.min(bd.rh ?? 0, (top - y0) * 0.4) : 0;
    out.push({
      bd, name: bd.n ?? bd.of ?? '',
      // Anillos orientados hacia la calle: el exterior en sentido positivo y los patios al revés, para que las
      // fachadas de los patios miren hacia dentro.
      outer: facing(simplifyRing(bd.r, bd.part ? 0.08 : 0.25), false),
      holes: bd.holes.map((q) => facing(simplifyRing(q, 0.25), true)),
      g0: Math.min(own, ref), y0, eave: Math.max(y0, top - rise), top,
    });
  }
  return out;
}

/** Subida de una cubierta de OSM sin roof:height: pendiente de teja en faldones y media esfera en cúpulas. */
function defaultRise(b: Building) {
  const w = orientedBox(b.r).hw;
  return b.rs === 'dome' || b.rs === 'onion' ? w : Math.min(4, w * 0.5);
}

/** Material y color de la cubierta: lo que diga OSM y, si no, teja o azotea según el edificio. */
function roofLook(b: Building, singular: boolean, wall: string, fallback: string, area: number): { mat: 'tile' | 'stone' | 'flat'; color: string } {
  if (b.terrace) return { mat: 'flat', color: '#b8b2a7' };
  if (b.rm === 'roof_tiles') return { mat: 'tile', color: '#bf7a5c' };
  // en los pináculos y remates menudos la cubierta es la propia piedra
  if (/slate|metal|copper|lead/.test(b.rm ?? '') && area > 12) return { mat: 'flat', color: '#aaa596' };
  if (b.part && singular) return { mat: 'stone', color: area < 60 || (b.rs && b.rs !== 'flat') ? wall : shade(wall, 0.95) };
  if (singular || ROOF_TILE.has(fallback)) return { mat: 'tile', color: singular ? '#bf7a5c' : fallback };
  return { mat: 'flat', color: fallback };
}

/** Bóvedas de los puentes sobre el río: la obra romana y barroca del Puente Romano y el hierro del de Enrique Estevan. */
function stoneBridge(p: Paints, r: Road, d: Deck) {
  const roman = /puente romano/i.test(r.n ?? ''), iron = /enrique estevan/i.test(r.n ?? '');
  if (!roman && !iron) return;
  const n = d.p.length / 2;
  // la recta entre los dos extremos (ambos puentes son rectos) y la altura del tablero a lo largo
  const ax = d.p[0], az = d.p[1], ex = d.p[n * 2 - 2] - ax, ez = d.p[n * 2 - 1] - az, len = Math.hypot(ex, ez);
  if (len < 20) return;
  const f = new Frame(ax, az, ex / len, ez / len, 0, len);
  const deckY = (u: number) => {
    for (let i = 1; i < n; i++) {
      const a = (d.p[i * 2 - 2] - ax) * f.dx + (d.p[i * 2 - 1] - az) * f.dz, b = (d.p[i * 2] - ax) * f.dx + (d.p[i * 2 + 1] - az) * f.dz;
      if (u <= b || i === n - 1) return d.deck[i - 1] + (d.deck[i] - d.deck[i - 1]) * Math.max(0, Math.min(1, (u - a) / (b - a || 1)));
    }
    return d.deck[0];
  };
  bridgeArches(p, f, r.w, roman ? 26 : 6, deckY, groundY, { pier: roman ? 3.4 : 3, color: roman ? '#cdbb98' : '#4d6b66', iron });
}

/** Lienzo de muralla: cara a los dos lados y almenado. */
function cityWall(b: Builder, p: Flat, height: number, walls: WallSeg[]) {
  let h = height;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (len < 0.5) continue;
    // Si sostiene un desnivel (el huerto de Calixto y Melibea), arranca al pie y acaba en pretil por encima de lo alto
    const ox = -(p[i + 3] - p[i + 1]) / len, oz = (p[i + 2] - p[i]) / len, ground: number[] = [];
    for (const t of [0, 0.5, 1]) for (const d of [-2.5, 2.5]) ground.push(groundY(p[i] + (p[i + 2] - p[i]) * t + ox * d, p[i + 1] + (p[i + 3] - p[i + 1]) * t + oz * d));
    const low = Math.min(...ground) - 0.5, drop = Math.max(...ground) - low - 0.5;
    if (drop > 2.5) h = Math.max(drop + 0.5, 0);
    else h = height;
    const f = new Frame(p[i], p[i + 1], (p[i + 2] - p[i]) / len, (p[i + 3] - p[i + 1]) / len, low, len);
    // en las esquinas cada tramo se alarga lo justo para que no quede una rendija
    const miter = (k: number) => {
      if (k < 2 || k + 3 >= p.length) return 0;
      const l1 = Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]) || 1, l2 = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]) || 1;
      const cos = ((p[k] - p[k - 2]) * (p[k + 2] - p[k]) + (p[k + 1] - p[k - 1]) * (p[k + 3] - p[k + 1])) / (l1 * l2);
      return Math.min(0.8, 0.8 * Math.sqrt(Math.max(0, (1 - cos) / (1 + cos + 1e-6))));
    };
    box(b, f, -miter(i), len + miter(i + 2), 0, h + 0.5, -0.8, 0.8, '#d2b888', true);
    const n = Math.floor(len / 1.8);
    for (let k = 0; k < n; k++) box(b, f, k * 1.8 + 0.3, k * 1.8 + 1.3, h + 0.5, h + 1.3, 0.3, 0.8, '#d8bf90', true);
    walls.push({ ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3] });
  }
}

function order(r: Road) {
  const o: Record<string, number> = {
    path: 0, track: 0, bridleway: 0, footway: 1, steps: 1, cycleway: 1, service: 2, pedestrian: 3,
    living_street: 4, unclassified: 5, residential: 5, tertiary: 6, secondary: 7, primary: 8, trunk: 9, motorway: 10,
  };
  return (o[r.k] ?? 5) + (r.b ? 20 : 0);
}

/**
 * Paredes de un anillo ya orientado con facing(), con UV en metros. El color se oscurece hacia abajo (`dark` en la
 * base, 1 arriba): en una calle estrecha las plantas bajas reciben menos cielo y acumulan la suciedad del tráfico.
 */
function extrude(b: Builder, r: Flat, y0: number, y1: number, color: string, dark: number, hidden: (edge: number) => boolean, photos?: PhotoWalls) {
  const n = r.length / 2, S = 3, base = shade(color, dark), cA = [base, color, base], cB = [base, color, color];
  let u = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = r[i * 2], az = r[i * 2 + 1], bx = r[j * 2], bz = r[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    if (!hidden(i)) {
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      const ua = u / S, ub = (u + len) / S;
      // donde hay foto, el material del edificio solo rellena lo que ella no cubre
      for (const [lo, hi] of photos?.draw(ax, az, bx, bz, y0, y1) ?? [[y0, y1]]) {
        const va = lo / S, vb = hi / S;
        b.tri([ax, lo, az], [ax, hi, az], [bx, lo, bz], [nx, 0, nz], cA, [ua, va, ua, vb, ub, va]);
        b.tri([bx, lo, bz], [ax, hi, az], [bx, hi, bz], [nx, 0, nz], cB, [ub, va, ua, vb, ub, vb]);
      }
    }
    u += len;
  }
}


/**
 * Cornisa: banda que vuela desde la fachada (inner) hasta outer, de altura h bajo y.
 * Frente y cara inferior; la superior la pone el tejado (o se omite en impostas).
 */
function cornice(b: Builder, inner: Flat, outer: Flat, y: number, h: number, color: string, open = false) {
  const n = inner.length / 2;
  const S = 3;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = outer[i * 2], az = outer[i * 2 + 1], bx = outer[j * 2], bz = outer[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const ua = u / S, ub = (u + len) / S;
    quad(b, [ax, y - h, az], [bx, y - h, bz], [ax, y, az], [bx, y, bz], [nx, 0, nz], color, [ua, 0, ub, 0, ua, h / S, ub, h / S]);
    const ix = inner[i * 2], iz = inner[i * 2 + 1], jx = inner[j * 2], jz = inner[j * 2 + 1];
    quad(b, [ix, y - h, iz], [jx, y - h, jz], [ax, y - h, az], [bx, y - h, bz], [0, -1, 0], shade(color, 0.8), [ua, 0, ub, 0, ua, 0.1, ub, 0.1]);
    if (open) quad(b, [ix, y, iz], [jx, y, jz], [ax, y, az], [bx, y, bz], [0, 1, 0], color, [ua, 0, ub, 0, ua, 0.1, ub, 0.1]);
    u += len;
  }
}

/** Muro bajo de espesor 0,3 m sobre un anillo: cara exterior, interior y albardilla. */
function lowWall(b: Builder, ring: Flat, y: number, h: number, color: string) {
  extrude(b, ring, y, y + h, color, 1, () => false);
  const inner = outsetRing(ring, -0.3);
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ix = inner[i * 2], iz = inner[i * 2 + 1], jx = inner[j * 2], jz = inner[j * 2 + 1];
    const len = Math.hypot(jx - ix, jz - iz);
    if (len < 0.05) continue;
    const nx = -(jz - iz) / len, nz = (jx - ix) / len; // hacia dentro
    const ul = len / 3;
    quad(b, [ix, y, iz], [jx, y, jz], [ix, y + h, iz], [jx, y + h, jz], [nx, 0, nz], shade(color, 0.85), [0, 0, ul, 0, 0, h / 3, ul, h / 3]);
    quad(b, [ring[i * 2], y + h, ring[i * 2 + 1]], [ring[j * 2], y + h, ring[j * 2 + 1]], [ix, y + h, iz], [jx, y + h, jz], [0, 1, 0], color, [0, 0, ul, 0, 0, 0.1, ul, 0.1]);
  }
}

/**
 * Azotea de un bloque del ensanche: antepecho de 0,9 m y, en las grandes, el casetón de la
 * escalera y el ascensor. Pocos triángulos, pero rompe la silueta de "caja" vista desde la calle.
 */
function roofTop(b: Builder, roofB: Builder, ring: Flat, holes: Flat[], y: number, color: string, seed: number) {
  lowWall(b, ring, y, 0.9, shade(color, 1.03));
  const area = Math.abs(signedArea(ring));
  if (area < 150 || hash(seed * 7 + 4) > 0.75) return;
  const [cx, cz] = centroidOf(ring);
  if (!pointInRing(cx, cz, ring) || holes.some((h) => pointInRing(cx, cz, h) || distToRing(cx, cz, h) < 3)) return;
  if (distToRing(cx, cz, ring) < 3) return;
  // orientado como el lado más largo
  let best = 0, dx = 1, dz = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ex = ring[i] - ring[j], ez = ring[i + 1] - ring[j + 1], l = Math.hypot(ex, ez);
    if (l > best) { best = l; dx = ex / l; dz = ez / l; }
  }
  const w = 2, dd = 1.6, h = 2.6;
  const c = [[-w, -dd], [w, -dd], [w, dd], [-w, dd]].map(([a, e]) => [cx + dx * a - dz * e, cz + dz * a + dx * e]);
  for (let k = 0; k < 4; k++) {
    const [ax, az] = c[k], [bx, bz] = c[(k + 1) % 4];
    const mx = (ax + bx) / 2 - cx, mz = (az + bz) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
    const lo = shade(color, 0.85);
    quad(b, [ax, y, az], [bx, y, bz], [ax, y + h, az], [bx, y + h, bz], [mx / ml, 0, mz / ml], [lo, lo, color, color], [0, 0, 1, 0, 0, 0.9, 1, 0.9]);
  }
  roofB.flatPoly({ r: c.flat(), holes: [] }, y + h, '#a29e97');
}

function collectWalls(out: WallSeg[], ring: Flat) {
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push({ ax: ring[i * 2], az: ring[i * 2 + 1], bx: ring[j * 2], bz: ring[j * 2 + 1] });
  }
}

/**
 * Colisión de portadas, columnas, escalinatas y estatuas: el corte de sus caras verticales a 60 cm del suelo, así
 * que siempre coincide con lo que se ve. `from`: primer dato de `b.pos` que se mira.
 */
function sliceWalls(out: WallSeg[], b: Builder, from: number) {
  const p = b.pos.data;
  for (let i = from; i < b.pos.length; i += 9) {
    if (Math.abs(b.nor.data[(i / 9) * 12 + 1]) > 63) continue;
    const cut = groundY(p[i], p[i + 2]) + 0.6, hit: number[] = [];
    for (let e = 0; e < 3; e++) {
      const a = i + e * 3, c = i + ((e + 1) % 3) * 3, ya = p[a + 1] - cut, yc = p[c + 1] - cut;
      if (ya > 0 === yc > 0) continue;
      const t = ya / (ya - yc);
      hit.push(p[a] + (p[c] - p[a]) * t, p[a + 2] + (p[c + 2] - p[a + 2]) * t);
    }
    if (hit.length === 4 && Math.hypot(hit[2] - hit[0], hit[3] - hit[1]) > 0.08) out.push({ ax: hit[0], az: hit[1], bx: hit[2], bz: hit[3] });
  }
}

function parapets(b: Builder, r: Road, { p, deck }: Deck) {
  const half = r.w / 2 + 0.25;
  for (let i = 0; i < p.length - 2; i += 2) {
    const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
    const ya = deck[i / 2], yb = deck[i / 2 + 1];
    const a0 = ya - 0.6, a1 = ya + 1.0, b0 = yb - 0.6, b1 = yb + 1.0;
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) continue;
    const ox = (-(z1 - z0) / len) * half, oz = ((x1 - x0) / len) * half;
    for (const s of [1, -1]) {
      const ax = x0 + ox * s, az = z0 + oz * s, bx = x1 + ox * s, bz = z1 + oz * s;
      const n = [(ox * s) / half, 0, (oz * s) / half];
      b.tri([ax, a0, az], [bx, b0, bz], [ax, a1, az], n, '#d2b688');
      b.tri([bx, b0, bz], [bx, b1, bz], [ax, a1, az], n, '#d2b688');
    }
  }
}

export function treeMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // las ramas pegadas a la cámara se deshacen en puntos: si no, taparían al jugador
  mat.onBeforeCompile = (sh) => {
    lit(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (length(vViewPosition) < 3.0 + 4.5 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`);
  };
  mat.customProgramCacheKey = () => 'salmantica-tree-1';
  return mat;
}

/**
 * Árboles instanciados: los que OSM tiene situados uno a uno y, en los parques y jardines que no los tienen, unos
 * cuantos al azar según la superficie.
 */
function plantTrees(city: City, onRoad: CarriagewayIndex, inside: (x: number, z: number) => boolean) {
  const pts: { x: number; z: number; s: number; c: number }[] = [];
  let seed = 1;
  const real = city.trees ?? [];
  for (let i = 0; i < real.length; i += 2) {
    const x = real[i], z = real[i + 1];
    if (!onRoad.hits(x, z) && !inside(x, z)) pts.push({ x, z, s: 0.7 + hash(i + 77) * 0.5, c: hash(i + 78) });
  }
  const mapped = pts.length;
  for (const g of city.green) {
    if (g.k === 'pitch' || g.k === 'playground') continue;
    const area = Math.abs(signedArea(g.r));
    if (area < 80) continue;
    const b = ringBounds(g.r);
    let own = 0;
    for (let i = 0; i < mapped && own < 3; i++) {
      const p = pts[i];
      if (p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1 && pointInRing(p.x, p.z, g.r)) own++;
    }
    if (own >= 3) continue;
    const want = Math.min(400, Math.floor(area / (g.k === 'forest' || g.k === 'wood' ? 60 : 160)));
    const { x0, z0, x1, z1 } = ringBounds(g.r);
    let placed = 0;
    for (let t = 0; t < want * 6 && placed < want; t++) {
      const x = x0 + hash(seed++) * (x1 - x0), z = z0 + hash(seed++) * (z1 - z0);
      if (!pointInRing(x, z, g.r) || g.holes.some((h) => pointInRing(x, z, h))) continue;
      // las zonas verdes de OSM a veces cubren la calzada (medianas, glorietas, bordes de parque)
      if (onRoad.hits(x, z)) continue;
      pts.push({ x, z, s: 0.75 + hash(seed++) * 0.6, c: hash(seed++) });
      placed++;
    }
  }
  const trunk = new THREE.CylinderGeometry(0.18, 0.28, 3, 5, 1, true).translate(0, 1.5, 0);
  const geo = mergeColored([[trunk, '#6b4e35']]), leaves = treeCrown();
  for (const name of ['position', 'normal', 'color'] as const) {
    const a = geo.getAttribute(name).array as Float32Array, all = new Float32Array(a.length + leaves[name].length);
    all.set(a);
    all.set(leaves[name], a.length);
    geo.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  geo.computeBoundingSphere();
  const mesh = new THREE.InstancedMesh(geo, treeMaterial(), Math.max(1, pts.length));
  mesh.count = pts.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const col = new THREE.Color();
  const greens = ['#5f8a3e', '#6f9a45', '#4f7a38', '#7ba150', '#587f3a'];
  pts.forEach((p, i) => {
    q.setFromEuler(e.set(0, p.c * Math.PI * 2, 0));
    m.compose(new THREE.Vector3(p.x, groundY(p.x, p.z) - 0.1, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
    mesh.setMatrixAt(i, m);
    // el tronco también se tiñe, pero su color base oscuro lo mantiene marrón
    mesh.setColorAt(i, col.set(greens[Math.floor(p.c * greens.length) % greens.length]));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'trees';
  return { mesh, count: pts.length };
}

/** ¿Cae (x, z) dentro de algún edificio? */
function insideBuilding(buildings: readonly Building[]) {
  const grid = new SpatialGrid<Flat>(40);
  for (const b of buildings) grid.addRing(b.r, b.r);
  return (x: number, z: number) => grid.near(x, z)?.some((r) => pointInRing(x, z, r)) ?? false;
}

/** Farolas en las aceras, cada ~30 m, alternando lados. */
function streetLamps(city: City, blocked: (x: number, z: number) => boolean) {
  const pos: { x: number; z: number; a: number }[] = [];
  // En los cruces la acera de una calle es la calzada de la otra: la farola se salta si cae sobre una calzada,
  // sobre un puente o dentro de un edificio.
  const onRoad = new CarriagewayIndex(city.roads, 0.9);
  for (const r of city.roads) {
    if (!CAR_ROADS.has(r.k) || r.k === 'service' || r.k === 'living_street' || r.tu || r.b) continue;
    let acc = 12, side = 1;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const x0 = r.p[i], z0 = r.p[i + 1], x1 = r.p[i + 2], z1 = r.p[i + 3];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.01) continue;
      const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      while (acc < len) {
        // el brazo apunta hacia la calzada; en aceras estrechas la farola se arrima al bordillo
        for (const gap of [2.4, 1.2]) {
          const off = (r.w / 2 + gap) * side;
          const lx = x0 + dx * acc - dz * off, lz = z0 + dz * acc + dx * off;
          if (onRoad.hits(lx, lz) || blocked(lx, lz)) continue;
          pos.push({ x: lx, z: lz, a: Math.atan2(dz * side, -dx * side) });
          break;
        }
        acc += 30;
        side = -side;
      }
      acc -= len;
    }
  }
  // en el casco, farola fernandina de fundición; en el resto, báculo moderno
  const cyl = (r1: number, r0: number, h: number, y: number, seg = 8) => new THREE.CylinderGeometry(r1, r0, h, seg).translate(0, y + h / 2, 0);
  const classic = mergeColored([
    [cyl(0.2, 0.27, 0.3, 0), '#26302c'], [cyl(0.11, 0.17, 0.65, 0.3), '#26302c'], [cyl(0.15, 0.15, 0.08, 0.95), '#26302c'],
    [cyl(0.05, 0.08, 2.3, 1.03), '#26302c'], [new THREE.BoxGeometry(0.6, 0.05, 0.05).translate(0, 3.15, 0), '#26302c'],
    [cyl(0.23, 0.12, 0.5, 3.33, 6), '#f3ead2'], [cyl(0.05, 0.28, 0.24, 3.83, 6), '#26302c'],
  ]);
  const modern = mergeColored([
    [new THREE.CylinderGeometry(0.07, 0.11, 4.2, 6).translate(0, 2.1, 0), '#2b2f2c'],
    [new THREE.BoxGeometry(0.08, 0.08, 0.9).translate(0, 4.1, 0.45), '#2b2f2c'],
    [new THREE.CylinderGeometry(0.15, 0.08, 0.32, 6).translate(0, 3.95, 0.85), '#f6e7b8'],
  ]);
  const meshes: THREE.InstancedMesh[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  for (const [geo, old] of [[classic, true], [modern, false]] as const) {
    const at = pos.filter((p) => Math.hypot(p.x, p.z) < OLD_TOWN_M === old);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, at.length));
    inst.count = at.length;
    at.forEach((p, i) => {
      q.setFromAxisAngle(up, p.a);
      m.compose(new THREE.Vector3(p.x, groundY(p.x, p.z) + Y.sidewalk, p.z), q, one);
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = true;
    inst.name = 'lamps';
    meshes.push(inst);
  }
  return { meshes, count: pos.length };
}
