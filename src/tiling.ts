/**
 * Reparto de una malla en baldosas. Solo trabaja con arrays, sin three.js, para poder hacerlo en otro hilo
 * (tiling.worker.ts) mientras el principal prepara el resto. Ver chunks.ts.
 */
export type Packed = Float32Array<ArrayBuffer> | Int8Array<ArrayBuffer> | Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>;
export interface Attr { name: string; array: Packed; itemSize: number; normalized: boolean }
/** Una malla sin índice. `side`: lado de la baldosa (m); `facing`: ordenar los triángulos de cada una por rumbo. */
export interface Job { attrs: Attr[]; side: number; facing: boolean; /** Baldosas de la zona: lo que asoma a otra se queda en la más cercana de estas. */ within?: ReadonlySet<number> }
export interface Part {
  index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
  attrs: Attr[];
  /** Primer vértice de cada rumbo, y el final. */
  sectors: number[] | null;
  box: [[number, number, number], [number, number, number]];
  /** Radio de la esfera que lo contiene, desde el centro de la caja. */
  radius: number;
}

/** Rumbos en que se reparten los muros de una baldosa; el grupo SECTORS es lo que no es vertical y se dibuja siempre. */
export const SECTORS = 16;

/** Rumbo (0 a SECTORS-1) hacia el que mira el triángulo que empieza en el vértice i, o SECTORS si no es vertical. */
export function sectorOf(p: ArrayLike<number>, i: number) {
  const k = i * 3, ux = p[k + 3] - p[k], uy = p[k + 4] - p[k + 1], uz = p[k + 5] - p[k + 2];
  const vx = p[k + 6] - p[k], vy = p[k + 7] - p[k + 1], vz = p[k + 8] - p[k + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, flat = Math.hypot(nx, nz);
  if (!(flat > 0) || Math.abs(ny) > flat * 1e-3) return SECTORS;
  return Math.floor((Math.atan2(nz, nx) / (2 * Math.PI) + 1) * SECTORS) % SECTORS;
}

/** Número de la baldosa de `side` m que contiene (x, z). */
export const tileKey = (x: number, z: number, side: number) => (Math.floor(x / side) + 32768) * 65536 + Math.floor(z / side) + 32768;

/** La baldosa de `within` más cercana a (x, z), si hay alguna al lado. */
function inside(x: number, z: number, side: number, key: number, within: ReadonlySet<number>) {
  if (within.has(key)) return key;
  let best = key, min = Infinity;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const k = key + i * 65536 + j;
    if (!within.has(k)) continue;
    const d = Math.hypot((Math.floor(x / side) + i + 0.5) * side - x, (Math.floor(z / side) + j + 0.5) * side - z);
    if (d < min) { min = d; best = k; }
  }
  return best;
}

/** Un atributo visto de 4 en 4 bytes, si se puede: los vértices se comparan y se copian más deprisa. */
function words(a: Packed, itemSize: number) {
  const bytes = a.BYTES_PER_ELEMENT * itemSize;
  return bytes % 4 || a.byteOffset % 4 ? { data: a, n: itemSize } : { data: new Int32Array(a.buffer, a.byteOffset, a.byteLength >> 2), n: bytes / 4 };
}

/** Vértices que se miran hacia atrás en busca de uno idéntico. */
const WINDOW = 6;

/** Reparte los triángulos por la baldosa de su centro y junta los vértices idénticos de triángulos seguidos. */
export function splitMesh({ attrs, side, facing, within }: Job): Part[] {
  const p = attrs.find((a) => a.name === 'position')!.array, tris = p.length / 9, kinds = facing ? SECTORS + 1 : 1;
  // casilla de cada triángulo: su baldosa (en orden de aparición) y, dentro de ella, su rumbo
  const tiles = new Map<number, number>(), slot = new Uint32Array(tris);
  for (let t = 0; t < tris; t++) {
    const i = t * 9, x = (p[i] + p[i + 3] + p[i + 6]) / 3, z = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
    let k = tileKey(x, z, side);
    if (within) k = inside(x, z, side, k, within);
    let b = tiles.get(k);
    if (b === undefined) tiles.set(k, b = tiles.size);
    slot[t] = b * kinds + (facing ? sectorOf(p, t * 3) : 0);
  }
  // se ordenan contando cuántos caen en cada casilla, sin una lista por baldosa
  const starts = new Uint32Array(tiles.size * kinds + 1), order = new Uint32Array(tris);
  for (let t = 0; t < tris; t++) starts[slot[t] + 1]++;
  for (let s = 1; s < starts.length; s++) starts[s] += starts[s - 1];
  const next = starts.slice();
  for (let t = 0; t < tris; t++) order[next[slot[t]]++] = t;

  const views = attrs.map((a) => ({ ...a, ...words(a.array, a.itemSize) })), rest = views.filter((v) => v.name !== 'position');
  const arrays = rest.map((v) => v.data), sizes = rest.map((v) => v.n);
  const same = (a: number, b: number) => {
    if (p[a * 3] !== p[b * 3] || p[a * 3 + 1] !== p[b * 3 + 1] || p[a * 3 + 2] !== p[b * 3 + 2]) return false;
    for (let q = 0; q < arrays.length; q++) {
      const n = sizes[q], data = arrays[q];
      for (let k = 0; k < n; k++) if (data[a * n + k] !== data[b * n + k]) return false;
    }
    return true;
  };
  let largest = 0;
  for (let b = 0; b < tiles.size; b++) largest = Math.max(largest, starts[(b + 1) * kinds] - starts[b * kinds]);
  // `from`: de qué vértice original sale cada uno de los que quedan
  const from = new Uint32Array(largest * 3), index = new Uint32Array(largest * 3), out: Part[] = [];
  for (let b = 0; b < tiles.size; b++) {
    const first = starts[b * kinds], end = starts[(b + 1) * kinds];
    let count = 0, at = 0;
    for (let o = first; o < end; o++) for (let v = order[o] * 3, stop = v + 3; v < stop; v++) {
      let k = count - 1;
      const last = Math.max(-1, k - WINDOW);
      while (k > last && !same(from[k], v)) k--;
      if (k === last) from[k = count++] = v;
      index[at++] = k;
    }
    const made = views.map(({ name, array, itemSize, normalized, data, n }) => {
      const arr = new (array.constructor as new (n: number) => Packed)(count * itemSize), to = words(arr, itemSize).data;
      for (let v = 0, w = 0; v < count; v++) for (let q = from[v] * n, stop = q + n; q < stop; q++) to[w++] = data[q];
      return { name, array: arr, itemSize, normalized };
    });
    out.push({
      index: count > 65535 ? index.slice(0, at) : Uint16Array.from(index.subarray(0, at)), attrs: made,
      sectors: facing ? Array.from({ length: kinds + 1 }, (_, s) => (starts[b * kinds + s] - first) * 3) : null,
      ...bounds(made.find((a) => a.name === 'position')!.array),
    });
  }
  return out;
}

function bounds(p: Packed): Pick<Part, 'box' | 'radius'> {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, far = 0;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
  for (let i = 0; i < p.length; i += 3) far = Math.max(far, (p[i] - cx) ** 2 + (p[i + 1] - cy) ** 2 + (p[i + 2] - cz) ** 2);
  return { box: [[x0, y0, z0], [x1, y1, z1]], radius: Math.sqrt(far) };
}
