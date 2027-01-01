import { fill, type Block } from './sight';

/**
 * Cuánto cielo ve cada punto de la ciudad. En una calle estrecha llega mucha menos luz del cielo que en una plaza, y sin
 * eso todas las sombras salen igual de claras y las calles parecen planas. Se calcula una vez, en otro hilo, y se guarda
 * en una imagen con la ciudad vista desde arriba: dibujarla cuesta una lectura por píxel. Ver light.ts.
 */
export interface SkyMap {
  /** Por celda: cielo que se ve desde el suelo, alto de los tejados de alrededor y altura del suelo. */
  data: Uint8Array<ArrayBuffer>;
  n: number;
  half: number;
}

/** Lado de la celda (m), tejado más alto que se guarda (m) y alturas del suelo que caben (m). */
export const CELL = 2, ROOF_MAX = 40, GROUND_MIN = -64, GROUND_SPAN = 128;
const NONE = -32768, RAYS = 16;
/** Distancias a las que se mira en cada rumbo (m): más seguidas de cerca, que es donde más se nota. */
const STEPS = [2, 4, 6, 9, 13, 18, 26, 38, 54];

export function skyMap(blocks: readonly Block[], half: number, groundY: (x: number, z: number) => number): SkyMap {
  const n = Math.ceil((half * 2) / CELL), m = n * CELL, fine = new Int16Array(m * m).fill(NONE);
  for (const b of blocks) fill(fine, m, half, b);
  // de 1 m a 2 m: la media de lo que ocupa, o nada si hay más calle que edificio
  const top = new Float32Array(n * n).fill(-Infinity), ground = new Float32Array(n * n), data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, a = j * CELL * m + i * CELL;
    let sum = 0, c = 0;
    for (const v of [fine[a], fine[a + 1], fine[a + m], fine[a + m + 1]]) if (v !== NONE) { sum += v; c++; }
    if (c >= 2) top[k] = sum / c / 10;
    ground[k] = groundY((i + 0.5) * CELL - half, (j + 0.5) * CELL - half);
  }
  // todo en listas planas y sin salirse del mapa: son cientos de millones de lecturas
  const S = STEPS.length, hop = new Int32Array(RAYS * S), inv = STEPS.map((d) => 1 / d), near20 = STEPS.filter((d) => d < 20).length;
  for (let r = 0; r < RAYS; r++) for (let s = 0; s < S; s++) {
    const a = (r + 0.5) * ((2 * Math.PI) / RAYS);
    hop[r * S + s] = Math.round((Math.sin(a) * STEPS[s]) / CELL) * n + Math.round((Math.cos(a) * STEPS[s]) / CELL);
  }
  // en el borde del mapa (a más de 1 km de la Plaza) no hay a qué dar sombra: cielo abierto
  const edge = Math.ceil(STEPS[S - 1] / CELL);
  const sky = new Float32Array(n * n).fill(-1), roof = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if (top[k] > ground[k]) continue; // dentro de un edificio
    if (i < edge || j < edge || i >= n - edge || j >= n - edge) { sky[k] = 1; continue; }
    const y = ground[k];
    let seen = 0, high = 0, near = 0;
    for (let r = 0; r < RAYS; r++) {
      let slope = 0;
      for (let s = 0; s < S; s++) {
        const h = top[k + hop[r * S + s]] - y;
        if (h <= 0) continue;
        if (h * inv[s] > slope) slope = h * inv[s];
        if (s < near20) { high += h; near++; break; } // el primer edificio de este rumbo manda; lo de detrás asoma poco
      }
      seen += 1 / (1 + slope * slope);
    }
    sky[k] = seen / RAYS;
    roof[k] = near ? high / near : 0;
  }
  spread(sky, roof, n);
  for (let k = 0; k < n * n; k++) {
    data[k * 4] = Math.round(255 * (sky[k] < 0 ? 1 : sky[k]));
    data[k * 4 + 1] = Math.round(255 * Math.min(1, roof[k] / ROOF_MAX));
    data[k * 4 + 2] = Math.round(255 * Math.min(1, Math.max(0, (ground[k] - GROUND_MIN) / GROUND_SPAN)));
    data[k * 4 + 3] = 255;
  }
  return { data, n, half };
}

/** Extiende los valores de la calle unos metros hacia dentro de los edificios, para que al leer junto al muro no se mezcle el interior. */
function spread(sky: Float32Array, roof: Float32Array, n: number) {
  for (let pass = 0; pass < 2; pass++) {
    const from = sky.slice();
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      if (from[k] >= 0) continue;
      let s = 0, h = 0, c = 0;
      for (const q of [k - 1, k + 1, k - n, k + n, k - n - 1, k - n + 1, k + n - 1, k + n + 1]) if (from[q] >= 0) { s += from[q]; h += roof[q]; c++; }
      if (c) { sky[k] = s / c; roof[k] = h / c; }
    }
  }
}
