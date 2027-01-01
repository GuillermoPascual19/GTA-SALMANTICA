import { centroidOf } from './geometry';
import { smoothRoads } from './roads';
import { setTerrain, smoothUnderRoads, type TerrainFile } from './terrain';
import type { CatastroFile, City, Local } from './types';
import { parseVents, ventAt } from './vents';

type Progress = (f: number) => void;

/**
 * Descarga un JSON del propio sitio informando del progreso (0 a 1). Devuelve null si no existe.
 * Un servidor con fallback de SPA (vite dev, vite preview) responde 200 con index.html a un fichero que no
 * existe: por eso cuenta como «no existe» todo lo que no sea JSON.
 */
export async function fetchJson<T>(path: string, onProgress: Progress = () => {}): Promise<T | null> {
  const text = await fetchText(path, onProgress);
  return text === null ? null : JSON.parse(text);
}

async function fetchText(path: string, onProgress: Progress): Promise<string | null> {
  const res = await fetch(new URL(path, document.baseURI)).catch((cause) => {
    throw new Error(`No se pudo descargar ${path}. Comprueba la conexión y vuelve a cargar.`, { cause });
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`No se pudo cargar ${path} (${res.status}).`);
  if (!(res.headers.get('content-type') ?? '').includes('json')) return null;
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '', got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  return text + decoder.decode();
}

/** Como fetchJson, pero un fallo (red, servidor, JSON roto) no corta la carga: se sigue sin ese fichero. */
export async function fetchOptional<T>(path: string, onProgress?: Progress): Promise<T | null> {
  try {
    return await fetchJson<T>(path, onProgress);
  } catch (e) {
    console.warn(`[salmantica] se sigue sin ${path}:`, e);
    return null;
  }
}

/** Los ficheros de la ciudad sin abrir: así se reparten a otros hilos sin convertirlos y copiarlos dos veces. */
export interface CityFiles { city: string; catastro: string | null; terrain: string | null; locales: string | null; vents: string | null }

/** Descarga la ciudad: calles y demás de OSM (imprescindible), y los edificios del Catastro y el relieve del IGN si están. */
export async function downloadCity(onProgress: Progress): Promise<CityFiles> {
  // todo a la vez: en una web publicada, pedir cada fichero al acabar el anterior suma una espera por fichero
  const got = [0, 0], report = (k: number) => (f: number) => { got[k] = f; onProgress((got[0] + got[1]) / 2); };
  const optional = (path: string, progress: Progress = () => {}) => fetchText(path, progress).catch((e) => { console.warn(`[salmantica] se sigue sin ${path}:`, e); return null; });
  const rest = Promise.all([optional('city/catastro.json', report(1)), optional('city/terrain.json'), optional('city/locales.json'), optional('overrides/vents.json')]);
  const city = await fetchText('city/city.json', report(0));
  if (!city) throw new Error('No se encontró city/city.json. Ejecuta "npm run data".');
  const [catastro, terrain, locales, vents] = await rest;
  return { city, catastro, terrain, locales, vents };
}

/** Un fichero dañado no corta la carga: se sigue sin él. */
function parseOptional<T>(text: string | null, name: string): T | null {
  try {
    return text === null ? null : JSON.parse(text);
  } catch (e) {
    console.warn(`[salmantica] se sigue sin ${name}:`, e);
    return null;
  }
}

/** Abre los ficheros y coloca el relieve (de este hilo). Sin Catastro quedan los edificios de OSM y sin relieve la ciudad sale plana. */
export function openCity(files: CityFiles): City {
  const city = JSON.parse(files.city) as City, terrain = parseOptional<TerrainFile>(files.terrain, 'el relieve');
  const cat = parseOptional<CatastroFile>(files.catastro, 'el Catastro'), locales = parseOptional<{ items: Local[] }>(files.locales, 'los negocios');
  if (terrain && applyTerrain(terrain)) {
    // rasantes suaves bajo las calles (antes de construir nada que pise el suelo)
    smoothUnderRoads(smoothRoads(city.roads));
    city.meta.terrain = terrain.meta.attribution;
  }
  city.locales = locales?.items ?? [];
  if (cat) {
    // huellas que son respiraderos a ras de suelo, no edificios (public/overrides/vents.json)
    const vents = parseVents(parseOptional(files.vents, 'los respiraderos'));
    for (const b of cat.buildings) {
      const vent = ventAt(b, vents);
      if (vent) (city.vents ??= []).push(vent);
      else city.buildings.push({ ...b, holes: b.holes ?? [], m: b.m ?? 0, c: b.c ?? null });
    }
    city.meta.catastro = cat.meta;
  }
  return city;
}

export const loadCity = async (onProgress: Progress) => openCity(await downloadCity(onProgress));

function applyTerrain(t: TerrainFile) {
  try {
    setTerrain(t);
    return true;
  } catch (e) {
    console.warn('[salmantica] relieve dañado, la ciudad sale plana:', e);
    return false;
  }
}

/** Busca un lugar por nombre en los datos; si no aparece, usa la posición aproximada. */
export function findPlace(city: City, re: RegExp, fallback: [number, number]): [number, number] {
  return (
    city.landmarks.find((l) => re.test(l.n))?.p ??
    city.plazas.filter((p) => p.n && re.test(p.n)).map((p) => centroidOf(p.r))[0] ??
    city.green.filter((g) => g.n && re.test(g.n)).map((g) => centroidOf(g.r))[0] ??
    city.buildings.filter((b) => b.n && re.test(b.n)).map((b) => centroidOf(b.r))[0] ??
    city.roads.filter((r) => r.n && re.test(r.n)).map((r) => centroidOf(r.p))[0] ??
    fallback
  );
}
