// Ancho de las calzadas según el hueco real entre fachadas.
// OSM casi nunca dice cuánto mide una calle, y un ancho fijo por tipo de vía se come las aceras de las estrechas: los
// coches rozan las paredes y todo parece pequeño al lado de una persona. Los edificios (Catastro u OSM) sí miden bien.

const CELL = 16;
const REACH = 24;
/** Acera que se intenta dejar a cada lado (m). */
export const SIDEWALK = 1.5;
const PARKED = 2.1;
const FITTED = /^(residential|unclassified|living_street|tertiary)$/;

/** Rejilla con los lados de todas las huellas. */
function wallGrid(rings) {
  const grid = new Map();
  for (const r of rings) for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, s = [r[i], r[i + 1], r[j], r[j + 1]];
    for (let x = Math.floor(Math.min(s[0], s[2]) / CELL); x <= Math.floor(Math.max(s[0], s[2]) / CELL); x++)
      for (let z = Math.floor(Math.min(s[1], s[3]) / CELL); z <= Math.floor(Math.max(s[1], s[3]) / CELL); z++) {
        const k = `${x},${z}`, list = grid.get(k);
        if (list) list.push(s); else grid.set(k, [s]);
      }
  }
  return grid;
}

/** Distancia desde (x, z) hasta la primera pared en la dirección unitaria (dx, dz); Infinity si no hay. */
function rayHit(grid, x, z, dx, dz) {
  let best = Infinity;
  const seen = new Set();
  for (let s = 0; s <= REACH && s - CELL < best; s += CELL / 2) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const k = `${Math.floor((x + dx * s) / CELL) + i},${Math.floor((z + dz * s) / CELL) + j}`;
    if (seen.has(k)) continue;
    seen.add(k);
    for (const [ax, az, bx, bz] of grid.get(k) ?? []) {
      const ex = bx - ax, ez = bz - az, d = dx * ez - dz * ex;
      if (Math.abs(d) < 1e-9) continue;
      const t = ((ax - x) * ez - (az - z) * ex) / d, u = ((ax - x) * dz - (az - z) * dx) / d;
      if (t > 0 && t <= REACH && u >= 0 && u <= 1 && t < best) best = t;
    }
  }
  return best;
}

/** Lo mínimo para que se pueda circular: un carril, o dos justos, y las filas de aparcamiento. */
export const minWidth = (r) => (r.o ? 3.4 : 5) + ({ 1: 1, 2: 1, 3: 2 }[r.pk] ?? 0) * PARKED;

/**
 * Estrecha las calzadas que no dejan acera. No toca las que tienen el ancho en OSM (`known`), los puentes ni los túneles,
 * y nunca ensancha. Devuelve cuántas ha cambiado.
 */
export function fitWidths(roads, rings, known = new Set()) {
  const grid = wallGrid(rings);
  let changed = 0;
  for (const r of roads) {
    if (!FITTED.test(r.k) || r.b || r.tu || known.has(r.id)) continue;
    const gaps = [];
    let samples = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const dx = r.p[i + 2] - r.p[i], dz = r.p[i + 3] - r.p[i + 1], l = Math.hypot(dx, dz), n = Math.floor(l / 4);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = r.p[i] + dx * t, z = r.p[i + 1] + dz * t;
        samples++;
        // el doble del lado más justo: la calzada va centrada en el eje de OSM
        const near = Math.min(rayHit(grid, x, z, -dz / l, dx / l), rayHit(grid, x, z, dz / l, -dx / l));
        if (Number.isFinite(near)) gaps.push(near * 2);
      }
    }
    // hace falta fachada en la mitad del recorrido: un solo saliente no estrecha la calle
    if (samples === 0 || gaps.length < samples / 2) continue;
    gaps.sort((a, b) => a - b);
    const w = Math.max(minWidth(r), Math.round((gaps[Math.floor(gaps.length * 0.3)] - 2 * SIDEWALK) * 10) / 10);
    if (w < r.w - 0.05) { r.w = w; changed++; }
  }
  return changed;
}
