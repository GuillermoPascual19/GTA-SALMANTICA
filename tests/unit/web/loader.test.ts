import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, findPlace, loadCity } from '../../../src/loader';
import { urlNumber } from '../../../src/config';
import type { City } from '../../../src/types';

const square = [0, 0, 10, 0, 10, 10, 0, 10];
const city = () => ({ meta: { halfSize: 100 }, roads: [], plazas: [{ n: 'Plaza Mayor', r: square, holes: [] }], buildings: [], water: [], rivers: [], green: [], places: [], landmarks: [] }) as unknown as City;
const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
const catastro = { meta: { attribution: 'Catastro', accessed: '2026-01-01' }, buildings: [{ r: square, h: 9 }] };

/** Sirve cada fichero de city/ con lo que diga `files`; lo que falte es un 404. */
function serve(files: Record<string, () => Response>) {
  vi.stubGlobal('document', { baseURI: 'https://ejemplo.test/' });
  vi.stubGlobal('fetch', async (u: URL) => files[u.pathname.replace('/city/', '')]?.() ?? new Response('', { status: 404 }));
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('loadCity', () => {
  it('suma los edificios del Catastro y rellena los campos vacíos', async () => {
    serve({ 'city.json': () => json(city()), 'catastro.json': () => json(catastro) });
    const c = await loadCity(() => {});
    expect(c.buildings).toEqual([{ r: square, h: 9, holes: [], m: 0, c: null }]);
    expect(c.meta.catastro?.attribution).toBe('Catastro');
  });

  it('sin Catastro ni relieve carga igual y sin avisos', async () => {
    serve({ 'city.json': () => json(city()) });
    await expect(loadCity(() => {})).resolves.toMatchObject({ buildings: [] });
    expect(warn).not.toHaveBeenCalled();
  });

  it('un fallo en los ficheros opcionales no impide jugar', async () => {
    serve({
      'city.json': () => json(city()),
      'catastro.json': () => new Response('', { status: 503 }),
      'terrain.json': () => json({ meta: { attribution: 'IGN' }, origin: [0, 0], step: 8, n: 10, h: 'AAAA' }), // cortado
    });
    const c = await loadCity(() => {});
    expect(c.meta.catastro).toBeUndefined();
    expect(c.meta.terrain).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('sin city.json no se puede jugar', async () => {
    serve({});
    await expect(loadCity(() => {})).rejects.toThrow(/city\.json/);
  });
});

describe('fetchJson', () => {
  it('el index.html de un servidor con fallback cuenta como «no existe»', async () => {
    serve({ 'x.json': () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }) });
    await expect(fetchJson('city/x.json')).resolves.toBeNull();
  });

  it('junta bien los caracteres partidos entre dos trozos e informa del progreso', async () => {
    const bytes = new TextEncoder().encode('{"n":"Rúa"}');
    const cut = 7; // en mitad de la ú
    const body = new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, cut)); c.enqueue(bytes.slice(cut)); c.close(); } });
    serve({ 'x.json': () => new Response(body, { headers: { 'content-type': 'application/json', 'content-length': String(bytes.length) } }) });
    const seen: number[] = [];
    await expect(fetchJson('city/x.json', (f) => seen.push(f))).resolves.toEqual({ n: 'Rúa' });
    expect(seen).toEqual([cut / bytes.length, 1]);
  });
});

it('findPlace usa los datos y, si no está, la posición aproximada', () => {
  expect(findPlace(city(), /^plaza mayor$/i, [9, 9])).toEqual([5, 5]);
  expect(findPlace(city(), /catedral/i, [9, 9])).toEqual([9, 9]);
});

it('urlNumber acota los números de la dirección', () => {
  expect(urlNumber('tile', 80, 5000, '?tile=0.001')).toBe(80);
  expect(urlNumber('tile', 80, 5000, '?tile=400')).toBe(400);
  for (const q of ['', '?tile=', '?tile=abc', '?tile=Infinity']) expect(urlNumber('tile', 80, 5000, q)).toBeNull();
});
