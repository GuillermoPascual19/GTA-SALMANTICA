// Altura real de los edificios a partir del LiDAR del IGN: superficie (MDS) menos terreno (MDT).
// El Catastro solo da plantas (una nave de iglesia cuenta como una) y en OSM muchas iglesias no tienen altura, así que
// salían de 4 m. La rejilla es de 5 m: sirve para el volumen de un edificio, no para una torre estrecha.
import { pointInRing, bboxOf } from './rings.mjs';

/** Separación de las muestras dentro de la huella (m). */
const STEP = 2;
/** Muestras mínimas (cada una son 4 m²): por debajo, la huella es menor que unas pocas celdas del LiDAR. */
const MIN_SAMPLES = { monument: 8, other: 25 };
/** En edificios corrientes el LiDAR corrige las plantas del Catastro como mucho estos metros (árboles, patios, obras). */
const MAX_FIX = 6;

const round1 = (v) => Math.round(v * 10) / 10;

/** Alturas sobre el terreno dentro de la huella, de menor a mayor. `above(x, z)` = MDS - MDT. */
export function sampleHeights(poly, above) {
  const [x0, z0, x1, z1] = bboxOf(poly.r);
  const out = [];
  for (let x = x0 + STEP / 2; x < x1; x += STEP) {
    for (let z = z0 + STEP / 2; z < z1; z += STEP) {
      if (!pointInRing(x, z, poly.r) || (poly.holes ?? []).some((h) => pointInRing(x, z, h))) continue;
      const v = above(x, z);
      if (Number.isFinite(v)) out.push(v);
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * Altura medida de un edificio: { h, rh } con h = punto más alto del tejado y rh = lo que sube el tejado sobre el
 * alero, o null si la huella es demasiado pequeña. `h0` es la altura estimada por plantas.
 */
export function measureHeight(poly, above, { monument, h0 }) {
  const v = sampleHeights(poly, above);
  if (v.length < (monument ? MIN_SAMPLES.monument : MIN_SAMPLES.other)) return null;
  const q = (f) => v[Math.floor(f * (v.length - 1))];
  if (!monument) {
    // alero ≈ mediana: los bordes de la huella mezclan calle y los faldones suben algo por encima
    const h = Math.min(h0 + MAX_FIX, Math.max(h0 - MAX_FIX, q(0.55)));
    return h >= 3 ? { h: round1(h) } : null;
  }
  const top = v.length < 25 ? q(0.8) : q(0.95);
  if (top < 3) return null;
  // en un tejado a dos aguas las alturas se reparten por igual entre alero y cumbrera: la mediana queda a la mitad
  const rh = Math.min(6, top * 0.35, Math.max(1.2, 2 * (top - q(0.5))));
  return { h: round1(top), rh: round1(rh) };
}
