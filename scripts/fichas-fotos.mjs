// Fichas sacadas de fotos con licencia libre (Panoramax), colocadas por posición: `data/fichas-fotos.json` es una lista
// de { x, z, f }, con un punto dentro del edificio en metros locales. Sirven cuando se ve la fachada en la foto pero no se
// sabe la referencia catastral. En `f`, un bajo `=` conserva el del edificio: las fotos de los pisos altos no lo enseñan.
import { readFile } from 'node:fs/promises';
import { pointInRing } from './rings.mjs';

export const FICHAS_FOTOS_FILE = 'data/fichas-fotos.json';

export async function readPhotoFichas(file = FICHAS_FOTOS_FILE) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; return []; }
}

/**
 * Cambia la ficha de cada edificio (todas sus partes) que contiene un punto de la lista. `keep(g)`: edificios revisados a
 * mano, que mandan sobre la foto. Devuelve cuántos ha cambiado.
 * @param {{ r: number[], g: number, f?: string }[]} parts
 * @param {{ x: number, z: number, f: string }[]} list
 * @param {(g: number) => boolean} [keep]
 */
export function applyPhotoFichas(parts, list, keep = () => false) {
  const byGroup = new Map();
  for (const { x, z, f } of list) {
    const hit = parts.find((b) => pointInRing(x, z, b.r));
    if (hit && !keep(hit.g)) byGroup.set(hit.g, f);
  }
  for (const b of parts) {
    const f = byGroup.get(b.g);
    if (!f) continue;
    const [wall, up, ground, ...extra] = f.split(' ');
    b.f = [wall, up, ground === '=' ? b.f?.split(' ')[2] ?? 'cpc' : ground, ...extra].join(' ');
  }
  return byGroup.size;
}
