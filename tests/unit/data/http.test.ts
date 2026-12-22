import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadTiff, exists, request, retry, writeAtomic } from '../../../scripts/http.mjs';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('retry', () => {
  it('repite hasta que funciona', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error('uno')).mockResolvedValue('bien');
    await expect(retry(fn, { delayMs: 0 })).resolves.toBe('bien');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('se rinde tras los intentos pedidos con el último error', async () => {
    let n = 0;
    await expect(retry(async () => { throw new Error(`fallo ${++n}`); }, { attempts: 3, delayMs: 0 })).rejects.toThrow('fallo 3');
    expect(n).toBe(3);
  });
});

describe('request', () => {
  it('corta un servidor que no contesta', async () => {
    vi.stubGlobal('fetch', (_url: string, o: RequestInit) => new Promise((_, reject) => {
      o.signal!.addEventListener('abort', () => reject(o.signal!.reason));
    }));
    await expect(request('https://ejemplo.test', { timeoutMs: 20 })).rejects.toThrow(/timeout/i);
  });

  it('un error HTTP es un error', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    await expect(request('https://ejemplo.test')).rejects.toThrow('HTTP 503');
  });

  it('un XML de error con código 200 no pasa por GeoTIFF', async () => {
    vi.stubGlobal('fetch', async () => new Response('<error/>', { headers: { 'content-type': 'text/xml' } }));
    await expect(downloadTiff('https://ejemplo.test')).rejects.toThrow(/TIFF/);
  });
});

describe('writeAtomic', () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'salmantica-')); });
  afterEach(() => rm(dir, { recursive: true }));

  it('crea la carpeta y escribe el fichero', async () => {
    const f = join(dir, 'raw', 'a.txt');
    await writeAtomic(f, 'hola');
    expect(await readFile(f, 'utf8')).toBe('hola');
    expect(await exists(f)).toBe(true);
  });

  it('una descarga cortada no deja nada que parezca una caché buena', async () => {
    const f = join(dir, 'a.zip');
    const cut = Readable.from((async function* () { yield Buffer.from('mitad'); throw new Error('conexión cortada'); })());
    await expect(writeAtomic(f, cut)).rejects.toThrow('conexión cortada');
    expect(await readdir(dir)).toEqual([]);
  });
});
