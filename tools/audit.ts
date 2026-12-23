import * as THREE from 'three';
import type { WallSeg } from '../src/city';
import { centroidOf, distToRing, pointInRing } from '../src/geometry';
import { SpatialGrid } from '../src/spatialGrid';
import { groundY } from '../src/terrain';
import type { Building, City } from '../src/types';

/**
 * Auditoría de la geometría de la ciudad: lo que a ojo se escapa entre veinte mil edificios.
 *  - `street`: piezas a la altura de una persona que se salen más de `MAX_OUT` metros de la huella del edificio
 *    (sin contar estatuas y fuentes, que están donde las pone OSM).
 *  - `ghost`: de esas piezas, las que además se atraviesan porque no tienen colisión.
 *  - `floating`: piezas que no se apoyan en nada (se buscan alrededor de los edificios con nombre).
 */
const MAX_OUT = 0.75;
const VOXEL = 0.7;

export interface Finding { x: number; z: number; y: number; size: number; near: string }

export function audit(city: City, group: THREE.Group, walls: readonly WallSeg[]) {
  const grid = new SpatialGrid<Building>(20);
  for (const b of city.buildings) {
    const xs = b.r.filter((_, i) => i % 2 === 0), zs = b.r.filter((_, i) => i % 2);
    grid.add(Math.min(...xs) - 9, Math.min(...zs) - 9, Math.max(...xs) + 9, Math.max(...zs) + 9, b);
  }
  const wallGrid = new SpatialGrid<WallSeg>(10);
  for (const w of walls) wallGrid.addSegment(w, w, 1.5);
  const meshes = group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && /^(buildings|details)$/.test(o.name));

  // ---- lo que invade la calle ----
  const cells = new Map<string, Finding & { ghost: boolean }>();
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position').array;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2], up = y - groundY(x, z);
      if (up < 0.5 || up > 2.4) continue;
      let out = Infinity, who: Building | null = null;
      for (const b of grid.near(x, z) ?? []) {
        const d = pointInRing(x, z, b.r) ? 0 : distToRing(x, z, b.r);
        if (d < out) { out = d; who = b; }
        if (!d) break;
      }
      if (out <= MAX_OUT || out > 8 || (city.props ?? []).some((q) => Math.hypot(q.p[0] - x, q.p[1] - z) < 3.5)) continue;
      const k = `${Math.round(x / 8)},${Math.round(z / 8)}`, old = cells.get(k);
      if (old && old.size >= out) continue;
      const solid = (wallGrid.near(x, z) ?? []).some((w) => {
        const dx = w.bx - w.ax, dz = w.bz - w.az, t = Math.max(0, Math.min(1, ((x - w.ax) * dx + (z - w.az) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - w.ax - dx * t, z - w.az - dz * t) < 0.9;
      });
      cells.set(k, { x, z, y: up, size: out, near: who?.n ?? who?.of ?? '', ghost: !solid });
    }
  }
  const street = [...cells.values()].sort((a, b) => b.size - a.size);

  // ---- lo que flota ----
  const seen = new Set<string>(), floating: Finding[] = [];
  for (const b of city.buildings) {
    const name = b.n ?? b.of;
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const [cx, cz] = centroidOf(b.r);
    floating.push(...floatingAround(meshes, cx, cz, 38, name));
  }
  const round = (f: Finding) => ({ ...f, x: Math.round(f.x), z: Math.round(f.z), y: Math.round(f.y * 10) / 10, size: Math.round(f.size * 10) / 10 });
  const uniq = floating.filter((a, i) => floating.findIndex((b) => Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y) < 3) === i);
  return { street: street.map(round), ghosts: street.filter((s) => s.ghost).length, floating: uniq.map(round) };
}

/** Rellena desde el suelo por contacto (vóxeles de 70 cm); lo que no se alcanza no se apoya en nada. */
function floatingAround(meshes: THREE.Mesh[], cx: number, cz: number, R: number, near: string): Finding[] {
  const key = (i: number, j: number, k: number) => (i + 200) * 1e6 + (j + 200) * 1000 + k + 200;
  const full = new Set<number>(), stack: [number, number, number][] = [], y0 = groundY(cx, cz);
  const put = (x: number, y: number, z: number) => {
    const i = Math.round((x - cx) / VOXEL), j = Math.round((y - y0) / VOXEL), k = Math.round((z - cz) / VOXEL), q = key(i, j, k);
    if (full.has(q)) return;
    full.add(q);
    // el borde de la ventana y el suelo cuentan como apoyo
    if (y < groundY(x, z) + 1 || Math.hypot(x - cx, z - cz) > R - 3) stack.push([i, j, k]);
  };
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position').array;
    for (let i = 0; i < p.length; i += 9) {
      if (Math.min(p[i], p[i + 3], p[i + 6]) > cx + R || Math.max(p[i], p[i + 3], p[i + 6]) < cx - R) continue;
      if (Math.min(p[i + 2], p[i + 5], p[i + 8]) > cz + R || Math.max(p[i + 2], p[i + 5], p[i + 8]) < cz - R) continue;
      const e = Math.max(Math.hypot(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]), Math.hypot(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]), Math.hypot(p[i + 6] - p[i + 3], p[i + 7] - p[i + 4], p[i + 8] - p[i + 5]));
      const n = Math.max(1, Math.ceil(e / (VOXEL * 0.8)));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
        const u = a / n, v = b / n, w = 1 - u - v;
        const x = p[i] * w + p[i + 3] * u + p[i + 6] * v, z = p[i + 2] * w + p[i + 5] * u + p[i + 8] * v;
        if (Math.hypot(x - cx, z - cz) < R) put(x, p[i + 1] * w + p[i + 4] * u + p[i + 7] * v, z);
      }
    }
  }
  const reach = (from: [number, number, number][], visit: Set<number>) => {
    for (const [i, j, k] of from) visit.add(key(i, j, k));
    let count = 0;
    while (from.length) {
      const [i, j, k] = from.pop()!;
      count++;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const q = key(i + a, j + b, k + c);
        if (full.has(q) && !visit.has(q)) { visit.add(q); from.push([i + a, j + b, k + c]); }
      }
    }
    return count;
  };
  const done = new Set<number>(), out: Finding[] = [];
  reach(stack, done);
  for (const q of full) {
    if (done.has(q)) continue;
    const i = Math.floor(q / 1e6) - 200, j = Math.floor((q % 1e6) / 1000) - 200, k = (q % 1000) - 200;
    const size = reach([[i, j, k]], done);
    if (size > 2) out.push({ x: cx + i * VOXEL, z: cz + k * VOXEL, y: y0 + j * VOXEL - groundY(cx + i * VOXEL, cz + k * VOXEL), size, near });
  }
  return out;
}
