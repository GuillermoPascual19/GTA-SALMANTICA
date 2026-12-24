// Cortados del relieve: murallas, muros de contención y taludes que la rejilla de 8 m convertía en laderas.
// Donde el MDT de 5 m tiene un escalón, cada celda de la rejilla lleva una corrección en nodos de 2 m calculada sin
// mezclar lo de arriba con lo de abajo: si hay una muralla dibujada en OSM, cada lado solo mira sus propias medidas; si
// no, manda la diferencia de altura (filtro bilateral). El resto del relieve no cambia.
const SUB = 4; // nodos cada 2 m
const SUB_WALL = 16; // y cada 0,5 m en las celdas que cruza una muralla, para que el escalón quede dentro del muro
const REACH = 14, SPACE = 6; // m
const RANGE = 1.8, RANGE_OPEN = 4; // m de diferencia que separan dos niveles: junto a una muralla y en ladera abierta, donde los metros enteros del WCS harían escalones
const CLIFF = 1.2, CLIFF_OPEN = 2.2; // m de error de la rejilla a partir de los que merece la pena corregir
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
 * [x, z, altura]; `walls`, los tramos de muralla [ax, az, bx, bz] cercanos.
 */
export function edgeHeight(x, z, pts, walls) {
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
  const range = near.length ? RANGE : RANGE_OPEN;
  let a = 0, b = 0;
  for (const p of use) {
    const w = Math.exp(-(d(p) ** 2) / (2 * SPACE ** 2) - (p[2] - ref[2]) ** 2 / (2 * range ** 2));
    a += w * p[2]; b += w;
  }
  return a / b;
}

/**
 * Correcciones finas de la rejilla `h` (metros, n×n, paso `step`, origen `o`). Devuelve dos grupos { sub, cells, d }: índice de cada
 * celda corregida y sus (sub+1)² diferencias en metros. En los bordes con celdas sin corregir la diferencia es 0.
 */
export function cliffPatches({ h, n, step, o, pts, walls, limit = Infinity }) {
  const W = new Float32Array(n * n);
  const grow = Math.ceil(FADE / step);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    if (Math.max(Math.abs(o + i * step), Math.abs(o + j * step)) > limit) continue;
    const x = o + i * step, z = o + j * step, e = edgeHeight(x, z, pts, walls);
    if (!(Math.abs(e - h[j * n + i]) > (walls.some((s) => segDist(x, z, s) < REACH + 6) ? CLIFF : CLIFF_OPEN))) continue;
    for (let b = -grow; b <= grow; b++) for (let a = -grow; a <= grow; a++) {
      const ii = i + a, jj = j + b;
      if (ii < 1 || jj < 1 || ii >= n - 1 || jj >= n - 1) continue;
      const w = Math.max(0, Math.min(1, (FADE - Math.hypot(a, b) * step) / (FADE - FULL)));
      if (w > W[jj * n + ii]) W[jj * n + ii] = w;
    }
  }
  const sets = [SUB, SUB_WALL].map((sub) => ({ sub, cells: [], d: [] }));
  const mix = (g, k, u, v) => (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + n] * (1 - u) + g[k + n + 1] * u) * v;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const k = j * n + i;
    if (!(W[k] || W[k + 1] || W[k + n] || W[k + n + 1])) continue;
    const cx = o + (i + 0.5) * step, cz = o + (j + 0.5) * step;
    const { sub, cells, d } = sets[walls.some((s) => segDist(cx, cz, s) < step * 0.71 + 0.5) ? 1 : 0];
    cells.push(k);
    for (let b = 0; b <= sub; b++) for (let a = 0; a <= sub; a++) {
      const u = a / sub, v = b / sub, w = mix(W, k, u, v);
      const e = w > 0 ? edgeHeight(o + (i + u) * step, o + (j + v) * step, pts, walls) : 0;
      d.push(w > 0 && Number.isFinite(e) ? w * (e - mix(h, k, u, v)) : 0);
    }
  }
  return sets;
}
