import * as THREE from 'three';
import type { City, Flat } from './types';
import { centroidOf, pointInRing, segDist2, type Segment } from './geometry';
import { SpatialGrid } from './spatialGrid';
import { groundY } from './terrain';

interface Anchor {
  name: string;
  x: number;
  z: number;
  angle: number; // dirección de la calle en el plano x/z
  major: boolean;
}

type NamedSegment = Segment & { name: string };

const MAJOR = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'motorway']);

/** Rótulos de calle en pantalla y búsqueda de la calle más cercana. */
export class StreetIndex {
  private anchors: Anchor[] = [];
  private grid = new SpatialGrid<NamedSegment>(50);
  private pool: HTMLDivElement[] = [];
  private v = new THREE.Vector3();

  constructor(private city: City, private layer: HTMLElement) {
    for (const r of city.roads) {
      if (!r.n || r.tu) continue;
      this.addAnchors(r.n, r.p, MAJOR.has(r.k));
      for (let i = 0; i < r.p.length - 2; i += 2) {
        const s = { name: r.n, ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3] };
        this.grid.addSegment(s, s);
      }
    }
    for (const p of city.plazas) {
      if (!p.n) continue;
      const [x, z] = centroidOf(p.r);
      this.anchors.push({ name: p.n, x, z, angle: 0, major: true });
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

  /** Nombre de la calle más cercana al punto (x, z), o null si no hay ninguna a menos de maxDist. */
  nearestStreet(x: number, z: number, maxDist = 35): string | null {
    for (const p of this.city.plazas) if (p.n && pointInRing(x, z, p.r)) return p.n;
    let best: string | null = null;
    let bestD2 = maxDist * maxDist;
    const cx = this.grid.index(x), cz = this.grid.index(z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const s of this.grid.at(cx + i, cz + j) ?? []) {
        const d2 = segDist2(x, z, s.ax, s.az, s.bx, s.bz);
        if (d2 < bestD2) { bestD2 = d2; best = s.name; }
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
