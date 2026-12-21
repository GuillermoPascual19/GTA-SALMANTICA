// Altura real del tablero de cada puente a partir del LiDAR del IGN.
// El MDS (superficie) ve el tablero; el MDT (terreno) ve el río debajo. Donde el MDS queda claramente por
// encima del MDT a lo largo de la vía, eso es el puente y su altura es la del MDS.
import { readFile } from 'node:fs/promises';
import { fromArrayBuffer } from 'geotiff';
import { utm30ToLatLon, latLonToUtm30 } from './utm.mjs';
import { CENTER } from './config.mjs';

/** Separación entre las muestras del perfil que se guarda en city.json (m). */
export const DECK_STEP = 5;
/** Por debajo de esto sobre el MDT no se considera que el MDS vea un tablero (m). */
const MIN_CLEARANCE = 1;
/**
 * Un tablero no sube más que esto sobre el más alto de sus dos extremos (m): los estribos y terraplenes ya
 * están en el MDT. Si el MDS da más, lo que ve son copas de árboles sobre una pasarela, no el puente.
 */
const MAX_OVER_ENDS = 3;

const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);
/** Metros locales del juego (x este, z sur) -> UTM 30N. */
export const localToUtm = (x, z) => latLonToUtm30(CENTER.lat - z / M_PER_DEG_LAT, CENTER.lon + x / M_PER_DEG_LON);
export { utm30ToLatLon };

const median = (a) => {
  const s = a.filter(Number.isFinite).sort((p, q) => p - q);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Lee un GeoTIFF en UTM y devuelve un muestreador bilineal (E, N) -> metros, NaN fuera o sin dato. */
export async function rasterSampler(file) {
  const buf = await readFile(file);
  const tiff = await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const img = await tiff.getImage();
  const W = img.getWidth(), H = img.getHeight();
  const [x0, , , y1] = img.getBoundingBox();
  const [dx, dy] = img.getResolution();
  const nd = img.getGDALNoData();
  const d = (await img.readRasters())[0];
  return (E, N) => {
    const fx = (E - x0) / dx - 0.5, fy = (N - y1) / dy - 0.5;
    if (fx < 0 || fy < 0 || fx > W - 1 || fy > H - 1) return NaN;
    const i = Math.min(W - 2, Math.floor(fx)), j = Math.min(H - 2, Math.floor(fy)), u = fx - i, v = fy - j;
    const g = (a, b) => {
      const val = d[b * W + a];
      return val === nd || val < -100 ? NaN : val;
    };
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
  };
}

/**
 * Perfil del tablero de una vía-puente: `n` alturas (m sobre `base`) repartidas por igual a lo largo de `p`,
 * o null si el LiDAR no ve un tablero (puente posterior al vuelo, vía mal etiquetada...).
 * `mds` y `mdt` reciben metros locales (x, z).
 */
export function measureDeck(p, w, mds, mdt, base) {
  const acc = [0];
  for (let i = 2; i < p.length; i += 2) acc.push(acc.at(-1) + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  const L = acc.at(-1);
  if (!(L > 1)) return null;
  const n = Math.max(2, Math.round(L / DECK_STEP) + 1);
  const deck = [], clear = [];
  let seg = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / (n - 1);
    while (seg < acc.length - 2 && acc[seg + 1] < s) seg++;
    const t = (s - acc[seg]) / (acc[seg + 1] - acc[seg] || 1);
    const ax = p[seg * 2], az = p[seg * 2 + 1], bx = p[seg * 2 + 2], bz = p[seg * 2 + 3];
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const ox = (-(bz - az) / len) * (w / 4), oz = ((bx - ax) / len) * (w / 4);
    // eje y dos líneas a un cuarto del ancho: la mediana quita farolas y peatones del vuelo
    const top = median([mds(x, z), mds(x + ox, z + oz), mds(x - ox, z - oz)]);
    const ground = median([mdt(x, z), mdt(x + ox, z + oz), mdt(x - ox, z - oz)]);
    deck.push(top);
    clear.push(top - ground);
  }
  if (deck.some((v) => !Number.isFinite(v))) return null;
  // ¿hay tablero? en el tramo central el MDS tiene que ir claramente por encima del terreno
  const mid = clear.slice(Math.floor(n * 0.25), Math.ceil(n * 0.75));
  if (!(median(mid.length ? mid : clear) >= MIN_CLEARANCE)) return null;
  // mediana móvil de 3 (copas de árboles y farolas sueltas) y tope a la mediana más 2,5 m
  const smooth = deck.map((_v, k) => median(deck.slice(Math.max(0, k - 1), k + 2)));
  const ends = Math.max(mdt(p[0], p[1]), mdt(p[p.length - 2], p[p.length - 1]));
  if (median(smooth) > ends + MAX_OVER_ENDS) return null;
  const cap = Math.min(median(smooth) + 2.5, ends + MAX_OVER_ENDS);
  return smooth.map((v) => Math.round((Math.min(v, cap) - base) * 10) / 10);
}
