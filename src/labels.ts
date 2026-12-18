import * as THREE from 'three';
import type { City, Flat } from './types';
import { groundY } from './terrain';

interface Anchor {
  name: string;
  x: number;
  z: number;
  angle: number; // dirección de la calle en el plano x/z
  major: boolean;
}

interface Seg {
  name: string;
  ax: number; az: number; bx: number; bz: number;
}

const MAJOR = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'motorway']);

/** Rótulos de calle en pantalla y búsqueda de la calle más cercana. */
export class StreetIndex {
  private anchors: Anchor[] = [];
  private grid = new Map<string, Seg[]>();
  private readonly cell = 50;
  private pool: HTMLDivElement[] = [];
  private v = new THREE.Vector3();

  constructor(private city: City, private layer: HTMLElement) {
    for (const r of city.roads) {
      if (!r.n || r.tu) continue;
      this.addAnchors(r.n, r.p, MAJOR.has(r.k));
      for (let i = 0; i < r.p.length - 2; i += 2) {
        const s: Seg = { name: r.n, ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3] };
        for (const key of this.cellsOf(s)) {
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(s);
        }
      }
    }
    for (const p of city.plazas) {
      if (!p.n) continue;
      let x = 0, z = 0;
      for (let i = 0; i < p.r.length; i += 2) { x += p.r[i]; z += p.r[i + 1]; }
      const n = p.r.length / 2;
      this.anchors.push({ name: p.n, x: x / n, z: z / n, angle: 0, major: true });
    }
  }

  /** Un rótulo cada ~120 m a lo largo de cada vía con nombre. */
  private addAnchors(name: string, p: Flat, major: boolean) {
    let acc = 60;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      while (acc <= len) {
        const t = acc / len;
        this.anchors.push({ name, x: ax + (bx - ax) * t, z: az + (bz - az) * t, angle: Math.atan2(bz - az, bx - ax), major });
        acc += 120;
      }
      acc -= len;
    }
    if (p.length >= 4 && !this.anchors.some((a) => a.name === name)) {
      // tramo corto: rótulo en el centro
      const m = Math.floor(p.length / 4) * 2;
      const j = Math.min(m + 2, p.length - 2);
      this.anchors.push({
        name, x: (p[m] + p[j]) / 2, z: (p[m + 1] + p[j + 1]) / 2,
        angle: Math.atan2(p[j + 1] - p[m + 1], p[j] - p[m]), major,
      });
    }
  }

  private cellsOf(s: Seg) {
    const keys: string[] = [];
    const x0 = Math.floor(Math.min(s.ax, s.bx) / this.cell), x1 = Math.floor(Math.max(s.ax, s.bx) / this.cell);
    const z0 = Math.floor(Math.min(s.az, s.bz) / this.cell), z1 = Math.floor(Math.max(s.az, s.bz) / this.cell);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) keys.push(x + ',' + z);
    return keys;
  }

  /** Nombre de la calle más cercana al punto (x, z), o null si no hay ninguna a menos de maxDist. */
  nearestStreet(x: number, z: number, maxDist = 35): string | null {
    for (const p of this.city.plazas) if (p.n && pointInRing(x, z, p.r)) return p.n;
    let best: string | null = null;
    let bestD = maxDist;
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const s of this.grid.get(cx + i + ',' + (cz + j)) ?? []) {
        const d = distToSeg(x, z, s);
        if (d < bestD) { bestD = d; best = s.name; }
      }
    }
    return best;
  }

  /** Barrio más cercano según los nodos place=* de OSM. */
  nearestZone(x: number, z: number): string {
    let best = 'Salamanca';
    let bestD = Infinity;
    for (const p of this.city.places) {
      const d = Math.hypot(p.p[0] - x, p.p[1] - z);
      if (d < bestD) { bestD = d; best = p.n; }
    }
    return best;
  }

  /** Coloca los rótulos visibles. Se llama cada fotograma. */
  update(camera: THREE.PerspectiveCamera, target: THREE.Vector3, width: number, height: number) {
    const dist = camera.position.distanceTo(target);
    const close = dist < 60;
    const labelY = close ? 3.2 : 1;
    const radius = Math.min(900, Math.max(180, dist * 1.4));
    const maxLabels = 34;
    const candidates: { a: Anchor; d: number }[] = [];
    for (const a of this.anchors) {
      const d = Math.hypot(a.x - target.x, a.z - target.z);
      if (d > radius) continue;
      if (!a.major && d > radius * 0.6 && dist > 500) continue;
      candidates.push({ a, d: d - (a.major ? 80 : 0) });
    }
    candidates.sort((p, q) => p.d - q.d);

    const shown: { a: Anchor; sx: number; sy: number }[] = [];
    for (const { a } of candidates) {
      if (shown.length >= maxLabels) break;
      // misma calle: separados al menos 220 m; cualquier rótulo: separados en pantalla
      if (shown.some((s) => s.a.name === a.name && Math.hypot(s.a.x - a.x, s.a.z - a.z) < 220)) continue;
      // a pie: sin rótulos pegados a la cámara, y a la altura de un letrero
      if (close && Math.hypot(a.x - camera.position.x, a.z - camera.position.z) < 14) continue;
      this.v.set(a.x, groundY(a.x, a.z) + labelY, a.z).project(camera);
      if (this.v.z > 1 || Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05) continue;
      const sx = (this.v.x * 0.5 + 0.5) * width;
      const sy = (-this.v.y * 0.5 + 0.5) * height;
      if (shown.some((s) => Math.abs(s.sx - sx) < 110 && Math.abs(s.sy - sy) < 22)) continue;
      shown.push({ a, sx, sy });
    }

    while (this.pool.length < shown.length) {
      const el = document.createElement('div');
      el.className = 'street-label';
      this.layer.appendChild(el);
      this.pool.push(el);
    }
    const p2 = new THREE.Vector3();
    this.pool.forEach((el, i) => {
      const s = shown[i];
      if (!s) { el.style.display = 'none'; return; }
      // ángulo de la calle proyectado en pantalla, siempre legible (nunca boca abajo)
      const gy = groundY(s.a.x, s.a.z) + labelY;
      this.v.set(s.a.x, gy, s.a.z).project(camera);
      p2.set(s.a.x + Math.cos(s.a.angle) * 10, gy, s.a.z + Math.sin(s.a.angle) * 10).project(camera);
      let ang = Math.atan2(-(p2.y - this.v.y) * height, (p2.x - this.v.x) * width);
      if (ang > Math.PI / 2) ang -= Math.PI;
      if (ang < -Math.PI / 2) ang += Math.PI;
      if (el.textContent !== s.a.name) el.textContent = s.a.name;
      el.style.display = '';
      el.classList.toggle('major', s.a.major);
      el.style.transform = `translate(${s.sx}px, ${s.sy}px) translate(-50%, -50%) rotate(${ang}rad)`;
    });
  }
}

function distToSeg(x: number, z: number, s: Seg) {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const l2 = dx * dx + dz * dz;
  let t = l2 ? ((x - s.ax) * dx + (z - s.az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
}

function pointInRing(x: number, z: number, r: Flat) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}
