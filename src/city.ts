import * as THREE from 'three';
import type { City, Flat, Poly, Road } from './types';

// Paleta original: piedra dorada de Villamayor, teja y asfalto cálido.
const STONE = ['#e6cc9c', '#dcbf8c', '#ecd5aa', '#d6b784', '#e1c493'];
const MODERN = ['#ece5d8', '#e2d9c9', '#d8ccb6', '#f0eadf', '#d5c5ab', '#c79a78'];
const ROOF_OLD = ['#bf7a5c', '#b26f54', '#c98663', '#a8705a'];
const ROOF_NEW = ['#a29e97', '#afaaa1', '#96928b', '#bf7a5c'];

const ROAD_COLOR: Record<string, string> = {
  motorway: '#3b3d42', trunk: '#3b3d42', primary: '#43454a', secondary: '#46484d', tertiary: '#4a4c51',
  residential: '#4d4f54', unclassified: '#4d4f54', service: '#55575b', living_street: '#8f8577',
  pedestrian: '#b9a98c', footway: '#b3a387', path: '#a8946f', steps: '#a9a093', cycleway: '#7a5552',
  track: '#9c8763', bridleway: '#9c8763',
};
const CAR_ROADS = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'service',
]);

/** Hash estable para variar colores sin aleatoriedad entre recargas. */
function hash(n: number) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967295;
}
const pick = <T,>(arr: T[], seed: number) => arr[Math.floor(hash(seed) * arr.length) % arr.length];

function signedArea(r: Flat) {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}
const toV2 = (r: Flat) => {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < r.length; i += 2) out.push(new THREE.Vector2(r[i], r[i + 1]));
  return out;
};

/** Acumula triángulos en arrays planos y construye un BufferGeometry al final. */
class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  private c = new THREE.Color();

  tri(a: number[], b: number[], c: number[], n: number[], color: string, uvs?: number[]) {
    this.pos.push(...a, ...b, ...c);
    this.nor.push(...n, ...n, ...n);
    this.c.set(color); // Color.set ya convierte de sRGB a lineal
    for (let i = 0; i < 3; i++) this.col.push(this.c.r, this.c.g, this.c.b);
    this.uv.push(...(uvs ?? [0, 0, 0, 0, 0, 0]));
  }

  /** Polígono horizontal (con huecos) a la altura y. */
  flatPoly(poly: Poly, y: number, color: string) {
    let outer = poly.r;
    if (outer.length < 6) return;
    if (signedArea(outer) < 0) outer = reverseFlat(outer);
    const holes = poly.holes.map((h) => (signedArea(h) > 0 ? reverseFlat(h) : h));
    const contour = toV2(outer);
    const holePts = holes.map(toV2);
    const faces = THREE.ShapeUtils.triangulateShape(contour, holePts);
    const all = contour.concat(...holePts);
    for (const [a, b, c] of faces) {
      // x/z -> (x, y, z); orden para que la normal mire hacia arriba
      this.tri([all[a].x, y, all[a].y], [all[c].x, y, all[c].y], [all[b].x, y, all[b].y], [0, 1, 0], color);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

function reverseFlat(r: Flat) {
  const out: Flat = [];
  for (let i = r.length - 2; i >= 0; i -= 2) out.push(r[i], r[i + 1]);
  return out;
}

/** Cinta de ancho w a lo largo de una polilínea, con uniones en inglete limitadas. */
function ribbon(b: Builder, p: Flat, w: number, y: number, color: string) {
  const n = p.length / 2;
  if (n < 2) return;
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
    // normal a la tangente media; escala de inglete limitada a 2.5
    const cos = Math.max(0.4, tx * d2x + tz * d2z);
    const ox = -tz * (half / cos), oz = tx * (half / cos);
    left.push([x + ox, y, z + oz]);
    right.push([x - ox, y, z - oz]);
  }
  for (let i = 0; i < n - 1; i++) {
    b.tri(left[i], left[i + 1], right[i], [0, 1, 0], color);
    b.tri(right[i], left[i + 1], right[i + 1], [0, 1, 0], color);
  }
  // remate redondeado barato: un cuadrado en cada extremo para tapar huecos en cruces
  for (const i of [0, n - 1]) {
    const x = p[i * 2], z = p[i * 2 + 1];
    const s = half * 0.98;
    b.tri([x - s, y, z - s], [x - s, y, z + s], [x + s, y, z - s], [0, 1, 0], color);
    b.tri([x + s, y, z - s], [x - s, y, z + s], [x + s, y, z + s], [0, 1, 0], color);
  }
}

/** Línea discontinua central para calles de doble sentido. */
function dashes(b: Builder, p: Flat, y: number) {
  const dash = 3, gap = 6, w = 0.15;
  let carry = 0;
  for (let i = 0; i < p.length - 2; i += 2) {
    const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.01) continue;
    const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
    const ox = -dz * w, oz = dx * w;
    for (let t = carry; t < len; t += dash + gap) {
      const t1 = Math.min(len, t + dash);
      const ax = x0 + dx * t, az = z0 + dz * t, bx = x0 + dx * t1, bz = z0 + dz * t1;
      b.tri([ax + ox, y, az + oz], [bx + ox, y, bz + oz], [ax - ox, y, az - oz], [0, 1, 0], '#e9e4d6');
      b.tri([ax - ox, y, az - oz], [bx + ox, y, bz + oz], [bx - ox, y, bz - oz], [0, 1, 0], '#e9e4d6');
    }
    carry = ((carry - len) % (dash + gap) + (dash + gap)) % (dash + gap);
  }
}

/** Textura procedural de fachada: una celda = una planta y un vano de 4 m. */
function facadeTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  // sombra en la línea de forjado
  g.fillStyle = 'rgba(0,0,0,0.10)';
  g.fillRect(0, 60, 64, 4);
  // ventana con balcón
  g.fillStyle = '#5b5760';
  g.fillRect(24, 18, 16, 28);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.fillRect(26, 20, 6, 24);
  g.fillStyle = 'rgba(60,45,30,0.45)';
  g.fillRect(21, 45, 22, 3);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export interface CityMeshes {
  group: THREE.Group;
  stats: { roads: number; buildings: number; triangles: number };
}

export function buildCity(city: City): CityMeshes {
  const group = new THREE.Group();
  const half = city.meta.halfSize;

  // ---- suelo ----
  const groundGeo = new THREE.PlaneGeometry(half * 2.6, half * 2.6);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ color: '#b8a888' }));
  ground.receiveShadow = true;
  ground.name = 'ground';
  group.add(ground);

  // ---- superficies planas (verde, agua, plazas, calles) ----
  const surf = new Builder();
  for (const g of city.green) surf.flatPoly(g, 0.02, g.k === 'forest' || g.k === 'wood' ? '#5f7a43' : '#7d9450');
  for (const w of city.water) surf.flatPoly(w, 0.04, '#3f6f7a');
  for (const r of city.rivers) if (city.water.length === 0) ribbon(surf, r.p, 60, 0.04, '#3f6f7a');
  for (const p of city.plazas) surf.flatPoly(p, 0.07, '#c7b391');

  const sorted = [...city.roads].sort((a, b) => order(a) - order(b));
  for (const r of sorted) {
    if (r.tu) continue;
    const isCar = CAR_ROADS.has(r.k);
    const base = r.b ? 0.9 : 0.06 + order(r) * 0.004;
    if (isCar && r.k !== 'service') ribbon(surf, r.p, r.w + 3.2, base - 0.002, '#b4a68e'); // acera
    ribbon(surf, r.p, r.w, base, ROAD_COLOR[r.k] ?? '#4d4f54');
    if (isCar && !r.o && r.w >= 7 && r.k !== 'service') dashes(surf, r.p, base + 0.003);
  }
  const surfaces = new THREE.Mesh(surf.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  surfaces.receiveShadow = true;
  surfaces.name = 'surfaces';
  group.add(surfaces);

  // ---- puentes: pretiles a ambos lados ----
  const rail = new Builder();
  for (const r of city.roads) if (r.b) parapets(rail, r);
  if (rail.pos.length) {
    const m = new THREE.Mesh(rail.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }

  // ---- edificios ----
  const walls = new Builder();
  const roofs = new Builder();
  city.buildings.forEach((bd, i) => {
    if (bd.r.length < 6) return;
    const [cx, cz] = centroidOf(bd.r);
    const old = Math.hypot(cx, cz) < 650;
    const wallColor = bd.c && /^#?[0-9a-f]{3,6}$/i.test(bd.c) ? (bd.c.startsWith('#') ? bd.c : '#' + bd.c)
      : pick(old ? STONE : MODERN, i * 7 + 1);
    const roofColor = pick(old ? ROOF_OLD : ROOF_NEW, i * 13 + 5);
    const top = Math.max(bd.h, bd.m + 1);
    extrude(walls, bd.r, bd.m, top, wallColor);
    for (const h of bd.holes) extrude(walls, h, bd.m, top, wallColor);
    roofs.flatPoly(bd, top, roofColor);
  });
  const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: facadeTexture() });
  const wallMesh = new THREE.Mesh(walls.build(), wallMat);
  wallMesh.castShadow = wallMesh.receiveShadow = true;
  wallMesh.name = 'buildings';
  const roofMesh = new THREE.Mesh(roofs.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  roofMesh.castShadow = roofMesh.receiveShadow = true;
  group.add(wallMesh, roofMesh);

  let triangles = 0;
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) triangles += (o.geometry.getAttribute('position').count / 3) | 0;
  });
  return { group, stats: { roads: city.roads.length, buildings: city.buildings.length, triangles } };
}

function order(r: Road) {
  const o: Record<string, number> = {
    path: 0, track: 0, bridleway: 0, footway: 1, steps: 1, cycleway: 1, service: 2, pedestrian: 3,
    living_street: 4, unclassified: 5, residential: 5, tertiary: 6, secondary: 7, primary: 8, trunk: 9, motorway: 10,
  };
  return (o[r.k] ?? 5) + (r.b ? 20 : 0);
}

function centroidOf(r: Flat) {
  let x = 0, z = 0;
  for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; }
  return [x / (r.length / 2), z / (r.length / 2)];
}

/** Paredes de un anillo, con UV en metros/celdas para la textura de fachada. */
function extrude(b: Builder, ring: Flat, y0: number, y1: number, color: string) {
  const r = signedArea(ring) > 0 ? ring : reverseFlat(ring); // orientación que deja la normal hacia fuera
  const n = r.length / 2;
  let u = 0;
  const floors = (y1 - y0) / 3.3;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = r[i * 2], az = r[i * 2 + 1], bx = r[j * 2], bz = r[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const u0 = u / 4, u1 = (u + len) / 4;
    const v0 = 0, v1 = floors;
    // planta baja sin ventanas si el edificio es bajo (muros, tapias)
    const uvA = y1 - y0 < 2.5 ? [0, 0, 0, 0, 0, 0] : null;
    b.tri([ax, y0, az], [ax, y1, az], [bx, y0, bz], [nx, 0, nz], color, uvA ?? [u0, v0, u0, v1, u1, v0]);
    b.tri([bx, y0, bz], [ax, y1, az], [bx, y1, bz], [nx, 0, nz], color, uvA ?? [u1, v0, u0, v1, u1, v1]);
    u += len;
  }
}

function parapets(b: Builder, r: Road) {
  const p = r.p;
  const half = r.w / 2 + 0.25;
  const y0 = 0.9, y1 = 1.9;
  for (let i = 0; i < p.length - 2; i += 2) {
    const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) continue;
    const ox = (-(z1 - z0) / len) * half, oz = ((x1 - x0) / len) * half;
    for (const s of [1, -1]) {
      const ax = x0 + ox * s, az = z0 + oz * s, bx = x1 + ox * s, bz = z1 + oz * s;
      const n = [ox * s / half, 0, oz * s / half];
      b.tri([ax, y0, az], [bx, y0, bz], [ax, y1, az], n, '#cdb184');
      b.tri([bx, y0, bz], [bx, y1, bz], [ax, y1, az], n, '#cdb184');
    }
  }
}
