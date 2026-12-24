import { ringBounds, segDist2, signedArea, type Segment } from './geometry';
import { SpatialGrid } from './spatialGrid';
import type { Flat, Poly } from './types';

/**
 * Agua en planta: dónde la hay, cuánto cubre y hacia dónde corre. El relieve del IGN mide la lámina de agua y no
 * el fondo (el láser no la atraviesa), así que el fondo es inventado: baja en rampa desde la orilla hasta `max`.
 */
const MIN_AREA = 500; // m²: por debajo es una fuente o un pilón, que se queda como suelo firme
const POND_AREA = 5000; // m²: hasta aquí es un estanque, que cubre poco
const RIVER_DEPTH = 3.4, POND_DEPTH = 0.9;
const SLOPE = 0.45; // lo que baja el fondo por cada metro que uno se aleja de la orilla
const MARGIN = 0.5; // m de agua junto a la orilla sin profundidad: aceras y sendas la rozan
const CURRENT = 0.5; // m/s
const NEAR = 8; // hasta dónde se busca la orilla; con SLOPE, a esa distancia ya se ha llegado a RIVER_DEPTH

interface Body { max: number; rows: Map<number, Segment[]> }
let bodies = new SpatialGrid<Body>(64);
let shore = new SpatialGrid<Segment>(NEAR);
let flow = new SpatialGrid<Segment>(100);

/** `limit`: mitad del lado de la zona que importa (el río de OSM sigue decenas de kilómetros). */
export function setWater(water: readonly Poly[], rivers: readonly { p: Flat }[], limit: number) {
  bodies = new SpatialGrid(64);
  shore = new SpatialGrid(NEAR);
  flow = new SpatialGrid(100);
  const inReach = (s: Segment) => Math.max(s.ax, s.bx) > -limit && Math.min(s.ax, s.bx) < limit && Math.max(s.az, s.bz) > -limit && Math.min(s.az, s.bz) < limit;
  const edges: Segment[] = [];
  for (const w of water) {
    const area = Math.abs(signedArea(w.r)), b = ringBounds(w.r);
    if (area < MIN_AREA || b.x1 < -limit || b.x0 > limit || b.z1 < -limit || b.z0 > limit) continue;
    // los lados se reparten por franjas de z: saber si un punto está dentro mira unos pocos y no los miles del río
    const body: Body = { max: area < POND_AREA ? POND_DEPTH : RIVER_DEPTH, rows: new Map() };
    for (const r of [w.r, ...w.holes]) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const s = { ax: r[j], az: r[j + 1], bx: r[i], bz: r[i + 1] };
      const z0 = Math.max(-limit, Math.min(s.az, s.bz)), z1 = Math.min(limit, Math.max(s.az, s.bz));
      for (let k = Math.floor(z0 / NEAR); k <= Math.floor(z1 / NEAR); k++) {
        const row = body.rows.get(k);
        if (row) row.push(s); else body.rows.set(k, [s]);
      }
      if (inReach(s)) edges.push(s);
    }
    bodies.add(Math.max(-limit, b.x0), Math.max(-limit, b.z0), Math.min(limit, b.x1), Math.min(limit, b.z1), body);
  }
  for (const s of edges) {
    // OSM parte el río en varios polígonos: donde se tocan hay agua a los dos lados y no es orilla
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 1e-6) continue;
    const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2, ox = ((s.bz - s.az) / len) * 0.3, oz = (-(s.bx - s.ax) / len) * 0.3;
    if (!(bodyAt(x + ox, z + oz) && bodyAt(x - ox, z - oz))) shore.addSegment(s, s);
  }
  for (const { p } of rivers) for (let i = 0; i + 3 < p.length; i += 2) {
    const s = { ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3] };
    if (inReach(s)) flow.addSegment(s, s, 100);
  }
}

function bodyAt(x: number, z: number): Body | undefined {
  let best: Body | undefined;
  for (const b of bodies.near(x, z) ?? []) {
    let inside = false;
    for (const s of b.rows.get(Math.floor(z / NEAR)) ?? []) {
      if (s.az > z !== s.bz > z && x < ((s.bx - s.ax) * (z - s.az)) / (s.bz - s.az) + s.ax) inside = !inside;
    }
    if (inside && b.max > (best?.max ?? 0)) best = b;
  }
  return best;
}

/** Distancia a la orilla más cercana, dentro o fuera del agua. Más allá de unos metros, Infinity. */
export function shoreDistance(x: number, z: number): number {
  const i = shore.index(x), j = shore.index(z);
  let d2 = Infinity;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of shore.at(i + a, j + b) ?? []) {
    d2 = Math.min(d2, segDist2(x, z, s.ax, s.az, s.bx, s.bz));
  }
  return d2 > NEAR * NEAR ? Infinity : Math.sqrt(d2);
}

/** Metros que baja el fondo respecto a la orilla. 0 en tierra. */
export function waterDepth(x: number, z: number): number {
  const b = bodyAt(x, z);
  return b ? Math.min(b.max, Math.max(0, (shoreDistance(x, z) - MARGIN) * SLOPE)) : 0;
}

/** Corriente (m/s): la del tramo de río más cercano. OSM dibuja los ríos en el sentido en que corren. */
export function currentAt(x: number, z: number, out: { x: number; z: number }) {
  let best: Segment | undefined, d2 = Infinity;
  if ((bodyAt(x, z)?.max ?? 0) > POND_DEPTH) for (const s of flow.near(x, z) ?? []) {
    const d = segDist2(x, z, s.ax, s.az, s.bx, s.bz);
    if (d < d2) { d2 = d; best = s; }
  }
  const len = best ? Math.hypot(best.bx - best.ax, best.bz - best.az) || 1 : 1;
  out.x = best ? ((best.bx - best.ax) / len) * CURRENT : 0;
  out.z = best ? ((best.bz - best.az) / len) * CURRENT : 0;
  return out;
}
