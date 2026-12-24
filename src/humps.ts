import * as THREE from 'three';
import { Y } from './city';
import { groundY, humpProfile, setHumps } from './terrain';
import type { City, Hump } from './types';

const ASPHALT = '#6b6a68', WHITE = '#f1eee6';
const HALF: Record<Hump['k'], number> = { paso: 3, lomo: 2, baden: 1.5, bandas: 2.6 };

/** Los resaltos de OSM: se dibujan sobre la calzada y, desde aquí, los notan las ruedas de todos los coches. */
export function buildHumps(city: City): THREE.Mesh | null {
  const list = city.humps ?? [];
  setHumps(list);
  if (!list.length) return null;
  const pos: number[] = [], col: number[] = [], c = new THREE.Color();
  for (const h of list) {
    const [ux, uz] = h.u, w = h.w / 2;
    /** Punto a `a` m a lo largo y `r` m a la derecha, `up` m por encima de la chapa del resalto. */
    const at = (a: number, r: number, up: number, flat = false) => {
      const x = h.p[0] + ux * a - uz * r, z = h.p[1] + uz * a + ux * r;
      return [x, groundY(x, z) + Y.marking + up + (flat ? 0 : Math.max(0, humpProfile(h.k, a))), z];
    };
    /** Añade triángulos, siempre con la cara hacia arriba: por detrás, three.js les da la luz del suelo y salen marrones. */
    const tri = (color: string, ...p: number[][]) => {
      c.set(color);
      for (let i = 0; i < p.length; i += 3) {
        const [o, q, r] = p.slice(i, i + 3), up = (q[2] - o[2]) * (r[0] - o[0]) - (q[0] - o[0]) * (r[2] - o[2]) >= 0;
        for (const v of up ? [o, q, r] : [o, r, q]) { pos.push(...v); col.push(c.r, c.g, c.b); }
      }
    };
    /** Rectángulo troceado para que siga el perfil y la cuesta. */
    const patch = (color: string, a0: number, a1: number, r0: number, r1: number, up: number) => {
      const n = Math.ceil((a1 - a0) / 0.5), m = Math.ceil((r1 - r0) / 2);
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
        const a = a0 + ((a1 - a0) * i) / n, b = a0 + ((a1 - a0) * (i + 1)) / n, p = r0 + ((r1 - r0) * j) / m, q = r0 + ((r1 - r0) * (j + 1)) / m;
        tri(color, at(a, p, up), at(b, q, up), at(b, p, up), at(a, p, up), at(a, q, up), at(b, q, up));
      }
    };
    const half = HALF[h.k];
    if (h.k === 'bandas') {
      for (let a = -half; a < half; a += 1.05) patch(WHITE, a, a + 0.5, -w + 0.2, w - 0.2, 0.012);
      continue;
    }
    patch(h.k === 'baden' ? '#55534f' : ASPHALT, -half, half, -w, w, 0.01);
    if (h.k === 'baden') continue;
    // los costados, junto al bordillo
    for (const r of [-w, w]) for (let a = -half; a < half; a += 0.5) tri(ASPHALT, at(a, r, 0.01), at(a + 0.5, r, 0.01), at(a, r, 0, true), at(a + 0.5, r, 0.01), at(a + 0.5, r, 0, true), at(a, r, 0, true));
    if (h.k === 'paso') { // la cebra, sobre la meseta
      const n = Math.floor(h.w - 0.3), first = -(n - 0.5) / 2;
      for (let i = 0; i < n; i++) patch(WHITE, -2, 2, first + i - 0.25, first + i + 0.25, 0.025);
    }
    // triángulos blancos en las rampas, con la punta hacia arriba
    const top = h.k === 'paso' ? 2.05 : 0.6;
    for (const s of [-1, 1]) for (let r = -w + 0.5; r + 0.35 < w; r += 1) tri(WHITE, at(s * half, r - 0.3, 0.025), at(s * half, r + 0.3, 0.025), at(s * top, r, 0.025));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  mesh.name = 'humps';
  return mesh;
}
