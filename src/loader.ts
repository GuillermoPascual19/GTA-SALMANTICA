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
  const res = await fetch(new URL(path, document.baseURI)).catch((cause) => {
    throw new Error(`No se pudo descargar ${path}. Comprueba la conexión y vuelve a cargar.`, { cause });
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`No se pudo cargar ${path} (${res.status}).`);
  if (!(res.headers.get('content-type') ?? '').includes('json')) return null;
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.json();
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
  return JSON.parse(text + decoder.decode());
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

/**
 * Carga la ciudad: calles y demás de OSM (imprescindible), más los edificios del Catastro y el relieve del
 * IGN si están. Sin Catastro quedan los edificios de OSM y sin relieve la ciudad sale plana.
 */
export async function loadCity(onProgress: Progress): Promise<City> {
  // todo a la vez: en una web publicada, pedir cada fichero al acabar el anterior suma una espera por fichero
  const got = [0, 0], report = (k: number) => (f: number) => { got[k] = f; onProgress((got[0] + got[1]) / 2); };
  const optional = Promise.all([
    fetchOptional<CatastroFile>('city/catastro.json', report(1)), fetchOptional<TerrainFile>('city/terrain.json'),
    fetchOptional<{ items: Local[] }>('city/locales.json'), fetchOptional('overrides/vents.json'),
  ]);
  const city = await fetchJson<City>('city/city.json', report(0));
  if (!city) throw new Error('No se encontró city/city.json. Ejecuta "npm run data".');
  const [cat, terrain, locales, ventFile] = await optional;
  if (terrain && applyTerrain(terrain)) {
    // rasantes suaves bajo las calles (antes de construir nada que pise el suelo)
    smoothUnderRoads(smoothRoads(city.roads));
    city.meta.terrain = terrain.meta.attribution;
  }
  city.locales = locales?.items ?? [];
  if (cat) {
    // huellas que son respiraderos a ras de suelo, no edificios (public/overrides/vents.json)
    const vents = parseVents(ventFile);
    for (const b of cat.buildings) {
      const vent = ventAt(b, vents);
      if (vent) (city.vents ??= []).push(vent);
      else city.buildings.push({ ...b, holes: b.holes ?? [], m: b.m ?? 0, c: b.c ?? null });
    }
    city.meta.catastro = cat.meta;
  }
  return city;
}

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
