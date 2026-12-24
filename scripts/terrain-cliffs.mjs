// Cortados del relieve: murallas, muros de contención y taludes que la rejilla de 8 m convertía en laderas.
// Donde el MDT de 5 m tiene un escalón, cada celda de la rejilla lleva una corrección en nodos de 2 m calculada sin
// mezclar lo de arriba con lo de abajo: si hay una muralla dibujada en OSM, cada lado solo mira sus propias medidas; si
// no, manda la diferencia de altura (filtro bilateral). El resto del relieve no cambia.
const SUB = 4; // nodos cada 2 m
const SUB_WALL = 16; // y cada 0,5 m en las celdas que cruza una muralla, para que el escalón quede dentro del muro
const REACH = 14, SPACE = 6; // m
const RANGE = 1.8, RANGE_OPEN = 4; // m de diferencia que separan dos niveles: junto a una muralla y en ladera abierta, donde los metros enteros del WCS harían escalones
const CLIFF = 1.2, CLIFF_OPEN = 2.2; // m de error de la rejilla a partir de los que merece la pena corregir
const SPACE_HOLD = 8, RANGE_HOLD = 5; // junto a un muro de contención hay calles a los dos lados: cada lado se promedia más, para que no hereden los escalones de metro del WCS
const HOLD_FULL = 8, HOLD_FADE = 16; // m a cada lado de un muro de contención en los que su bancal manda sobre el alisado de las calles
const FOOT = 0.36; // m al muro: con nodos cada 0,5 m, siempre hay uno así en cada cruce
const FULL = 8, FADE = 20; // m alrededor del cortado: corrección completa y donde se acaba

function segDist(px, pz, s) {
  const dx = s[2] - s[0], dz = s[3] - s[1], l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((px - s[0]) * dx + (pz - s[1]) * dz) / l)) : 0;
  return Math.hypot(px - s[0] - dx * t, pz - s[1] - dz * t);
}
const side = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
const crosses = (ax, az, bx, bz, s) =>
  side(ax, az, bx, bz, s[0], s[1]) * side(ax, az, bx, bz, s[2], s[3]) < 0 && side(s[0], s[1], s[2], s[3], ax, az) * side(s[0], s[1], s[2], s[3], bx, bz) < 0;

/**
 * Altura en (x, z) sin mezclar los dos lados de un cortado. `pts(x, z, r)` da las medidas originales cercanas como
 * [x, z, altura]; `walls`, los tramos de muralla [ax, az, bx, bz] cercanos; `hold`: son muros de contención, no muralla.
 */
export function edgeHeight(x, z, pts, walls, hold = false) {
  const near = walls.filter((s) => segDist(x, z, s) < REACH + 6);
  let use = pts(x, z, REACH);
  if (near.length) {
    // junto al muro, el píxel de 5 m ya mezcla los dos niveles: no vale para ninguno
    const own = use.filter((p) => near.every((s) => !crosses(x, z, p[0], p[1], s) && segDist(p[0], p[1], s) > 3.6));
    if (own.length) use = own;
  }
  if (!use.length) return NaN;
  const d = (p) => Math.hypot(p[0] - x, p[1] - z);
  let ref = use[0];
  for (const p of use) if (d(p) < d(ref)) ref = p;
  const range = hold ? RANGE_HOLD : near.length ? RANGE : RANGE_OPEN, space = hold ? SPACE_HOLD : SPACE;
  let a = 0, b = 0;
  for (const p of use) {
    const w = Math.exp(-(d(p) ** 2) / (2 * space ** 2) - (p[2] - ref[2]) ** 2 / (2 * range ** 2));
    a += w * p[2]; b += w;
  }
  return a / b;
}

/**
 * Escaleras que salvan un muro de contención: entre su pie y su cabeza el terreno es una rampa del ancho de la escalera, y a los lados
 * el bancal sigue cortado. `close` es el tramo que lo corta arriba. `ways`: { p, w } de las escaleras.
 */
export function flightsThrough(ways, holds, pts) {
  const level = (x, z) => { const q = pts(x, z, 4).map((p) => p[2]); return q.length ? q.reduce((a, b) => a + b) / q.length : NaN; };
  const out = [];
  for (const { p, w } of ways) {
    const n = p.length, a = [p[0], p[1]], b = [p[n - 2], p[n - 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 2 || len > 16 || !holds.some((s) => segDist(...a, s) < 4 || segDist(...b, s) < 4)) continue;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    const rise = level(b[0] + ux * 3, b[1] + uz * 3) - level(a[0] - ux * 3, a[1] - uz * 3);
    if (!(Math.abs(rise) > 1)) continue;
    const [foot, head] = rise > 0 ? [a, b] : [b, a], sg = Math.sign(rise), half = w / 2 + 0.8;
    out.push({
      foot, head, half: w / 2 + 0.2, out: [ux * sg, uz * sg],
      close: [head[0] - uz * half, head[1] + ux * half, head[0] + uz * half, head[1] - ux * half],
    });
  }
  return out;
}

/** Altura de la rampa de una escalera en (x, z), o NaN si no cae en ninguna. Hay que pasar antes por levelFlights. */
function flightHeight(flights, x, z) {
  for (const f of flights) {
    const dx = f.head[0] - f.foot[0], dz = f.head[1] - f.foot[1], l = Math.hypot(dx, dz);
    const t = ((x - f.foot[0]) * dx + (z - f.foot[1]) * dz) / (l * l);
    if (t < 0 || t > 1.05 || Math.abs((x - f.foot[0]) * dz - (z - f.foot[1]) * dx) / l > f.half) continue;
    return f.y0 + (f.y1 - f.y0) * Math.min(1, t);
  }
  return NaN;
}

/** Pone a cada escalera la altura de su pie y de su cabeza, con los dos lados ya separados. */
export function levelFlights(flights, holds, pts, cityWalls) {
  const near = wallIndex([...cityWalls, ...holds]);
  const at = (x, z) => edgeHeight(x, z, pts, near(x, z), true);
  return flights.filter((f) => holds.includes(f.close)).map((f) => ({
    ...f, y0: at(f.foot[0] - f.out[0] * 0.5, f.foot[1] - f.out[1] * 0.5), y1: at(f.head[0] + f.out[0] * 0.8, f.head[1] + f.out[1] * 0.8),
  })).filter((f) => f.y1 - f.y0 > 0.8);
}

/**
 * Quita los tramos de muro cuyo bancal dejaría un escalón en una vía: donde la calle dobla la punta del muro, el relieve de
 * verdad es una rampa que los datos de 5 m no ven. `ways`: { p, steep } de las vías por las que se rueda, con la pendiente máxima de cada una.
 */
export function clearOfWays(holds, ways, pts, cityWalls) {
  for (let pass = 0; pass < 4; pass++) {
    const near = wallIndex([...cityWalls, ...holds]), nearHold = wallIndex(holds), bad = new Set();
    for (const { p, steep = 0.35 } of ways) for (let i = 0; i + 3 < p.length; i += 2) {
      const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      let last = NaN;
      for (let u = 0; u <= len; u += 1) {
        const x = p[i] + ((p[i + 2] - p[i]) * u) / (len || 1), z = p[i + 1] + ((p[i + 3] - p[i + 1]) * u) / (len || 1);
        const by = nearHold(x, z).filter((s) => segDist(x, z, s) < HOLD_FADE);
        const y = by.length ? edgeHeight(x, z, pts, near(x, z), true) : NaN;
        if (Math.abs(y - last) > steep) for (const s of by) bad.add(s);
        last = y;
      }
    }
    if (!bad.size) break;
    holds = holds.filter((s) => !bad.has(s));
  }
  return holds;
}

/** Tramos que pueden quedar a menos de 20 m de un punto: con cientos de muros no se puede mirar todos en cada nodo. */
function wallIndex(walls, cell = 32) {
  const grid = new Map();
  for (const s of walls) {
    for (let i = Math.floor((Math.min(s[0], s[2]) - 20) / cell); i <= Math.floor((Math.max(s[0], s[2]) + 20) / cell); i++) {
      for (let j = Math.floor((Math.min(s[1], s[3]) - 20) / cell); j <= Math.floor((Math.max(s[1], s[3]) + 20) / cell); j++) {
        const key = i + ',' + j;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(s);
      }
    }
  }
  return (x, z) => grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? [];
}

/**
 * Correcciones finas de la rejilla `h` (metros, n×n, paso `step`, origen `o`). Devuelve dos grupos { sub, cells, d }: índice de cada
 * celda corregida y sus (sub+1)² diferencias en metros. En los bordes con celdas sin corregir la diferencia es 0.
 * `flights`: escaleras que suben por un hueco de esos muros (flightsThrough). `holds`: tramos de muro de contención con desnivel (holdingWalls). `hold` son los nodos de la rejilla junto a ellos, [índice, peso 0-1]:
 * ahí la calle de arriba y la de abajo no se alisan juntas (smoothUnderRoads en src/terrain.ts).
 * @param {{ h: Float32Array, n: number, step: number, o: number, pts: Function, walls: number[][], holds?: number[][], flights?: object[], limit?: number }} arg
 */
// prettier
export function cliffPatches({ h, n, step, o, pts, walls: cityWalls, holds = [], flights = [], limit = Infinity }) {
  const W = new Float32Array(n * n), hold = [];
  const near = wallIndex([...cityWalls, ...holds]), nearHold = wallIndex(holds);
  const level = (x, z) => edgeHeight(x, z, pts, near(x, z), nearHold(x, z).some((s) => segDist(x, z, s) < REACH + 6));
  const grow = Math.ceil(FADE / step);
  // al pie de un muro de contención manda el lado bajo: así el escalón queda dentro del muro y no asoma tierra por delante
  const height = (x, z) => {
    const ramp = nearHold(x, z).length ? flightHeight(flights, x, z) : NaN;
    if (Number.isFinite(ramp)) return ramp;
    for (const s of nearHold(x, z)) {
      if (segDist(x, z, s) > FOOT) continue;
      const l = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1, nx = -(s[3] - s[1]) / l, nz = (s[2] - s[0]) / l;
      const d = (x - s[0]) * nx + (z - s[1]) * nz;
      const sides = [0.8, -0.8].map((k) => level(x + nx * (k - d), z + nz * (k - d))).filter(Number.isFinite);
      if (sides.length) return Math.min(...sides);
    }
    return level(x, z);
  };
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    if (Math.max(Math.abs(o + i * step), Math.abs(o + j * step)) > limit) continue;
    const x = o + i * step, z = o + j * step, e = height(x, z);
    if (!(Math.abs(e - h[j * n + i]) > (near(x, z).some((s) => segDist(x, z, s) < REACH + 6) ? CLIFF : CLIFF_OPEN))) continue;
    for (let b = -grow; b <= grow; b++) for (let a = -grow; a <= grow; a++) {
      const ii = i + a, jj = j + b;
      if (ii < 1 || jj < 1 || ii >= n - 1 || jj >= n - 1) continue;
      const w = Math.max(0, Math.min(1, (FADE - Math.hypot(a, b) * step) / (FADE - FULL)));
      if (w > W[jj * n + ii]) W[jj * n + ii] = w;
    }
  }
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const x = o + i * step, z = o + j * step;
    if (Math.max(Math.abs(x), Math.abs(z)) > limit) continue;
    const d = Math.min(...nearHold(x, z).map((s) => segDist(x, z, s))), w = Math.min(1, (HOLD_FADE - d) / (HOLD_FADE - HOLD_FULL)), k = j * n + i;
    if (!(w > 0)) continue;
    hold.push([k, w]);
    W[k] = Math.max(W[k], w);
  }
  const sets = [SUB, SUB_WALL].map((sub) => ({ sub, cells: [], d: [] }));
  const mix = (g, k, u, v) => (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + n] * (1 - u) + g[k + n + 1] * u) * v;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const k = j * n + i;
    if (!(W[k] || W[k + 1] || W[k + n] || W[k + n + 1])) continue;
    const cx = o + (i + 0.5) * step, cz = o + (j + 0.5) * step;
    const { sub, cells, d } = sets[near(cx, cz).some((s) => segDist(cx, cz, s) < step * 0.71 + 0.5) ? 1 : 0];
    cells.push(k);
    for (let b = 0; b <= sub; b++) for (let a = 0; a <= sub; a++) {
      const u = a / sub, v = b / sub, w = mix(W, k, u, v);
      const e = w > 0 ? height(o + (i + u) * step, o + (j + v) * step) : 0;
      d.push(w > 0 && Number.isFinite(e) ? w * (e - mix(h, k, u, v)) : 0);
    }
  }
  return Object.assign(sets, { hold });
}

/**
 * Trozos de muro que de verdad sostienen un bancal: `min` m de desnivel entre un lado y otro, y `length` m de largo. Los que quedan
 * a menos de `apart` m de la muralla no cuentan: allí el relieve ya lo separa ella.
 */
export function holdingWalls(lines, pts, cityWalls, { min = 2.5, length = 12, apart = 40 } = {}) {
  const level = (x, z) => { const q = pts(x, z, 4).map((p) => p[2]); return q.length ? q.reduce((a, b) => a + b) / q.length : NaN; };
  const all = lines.map((p) => {
    const bits = [], drops = [];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], len = Math.hypot(dx, dz), m = Math.ceil(len / 6);
      for (let k = 0; k < m; k++) {
        const s = [p[i] + (dx * k) / m, p[i + 1] + (dz * k) / m, p[i] + (dx * (k + 1)) / m, p[i + 1] + (dz * (k + 1)) / m];
        const x = (s[0] + s[2]) / 2, z = (s[1] + s[3]) / 2, nx = (-dz / len) * 6, nz = (dx / len) * 6;
        const d = Math.abs(level(x + nx, z + nz) - level(x - nx, z - nz));
        if (Number.isFinite(d)) drops.push(d);
        if (!cityWalls.some((c) => segDist(x, z, c) < apart)) bits.push(s);
      }
    }
    const total = bits.reduce((l, s) => l + Math.hypot(s[2] - s[0], s[3] - s[1]), 0);
    drops.sort((a, b) => a - b);
    return { p, bits, holds: total >= length && drops[Math.floor(drops.length * 0.6)] >= min, some: drops[drops.length - 1] >= min };
  });
  // un saliente corto (el de la cruz de Tentenecio) mide menos, pero es parte del muro que tiene al lado
  const main = all.filter((w) => w.holds).flatMap((w) => w.bits);
  const joined = (p) => p.some((x, i) => i % 2 === 0 && main.some((s) => segDist(x, p[i + 1], s) < 4));
  return all.flatMap((w) => (w.holds || (w.some && joined(w.p)) ? w.bits : []));
}
