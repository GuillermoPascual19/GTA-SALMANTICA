// Descargas de los scripts de datos: con tiempo límite, reintentos y sin dejar ficheros a medias.
import { rename, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const USER_AGENT = 'salmantica-city-builder/0.1';

/** ¿Existe el fichero y no está vacío? */
export async function exists(path) {
  try { return (await stat(path)).size > 0; } catch { return false; }
}

/**
 * fetch con tiempo límite, que cubre también la descarga del cuerpo: un servidor que acepta la conexión y no
 * contesta no puede dejar colgada la compilación. Lanza un error si la respuesta no es 2xx.
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number }} [options]
 */
export async function request(url, { timeoutMs = 120_000, headers, ...init } = {}) {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/** Descarga un GeoTIFF. Los WCS del IGN contestan 200 con un XML cuando fallan: eso cuenta como error. */
export async function downloadTiff(url) {
  const res = await request(url);
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('tiff')) throw new Error(`se esperaba un TIFF y llegó «${type}»`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Repite `fn` hasta que funcione. Espera entre intentos (no después del último) y lanza el último error.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{ attempts?: number, delayMs?: number }} [options]
 * @returns {Promise<T>}
 */
export async function retry(fn, { attempts = 3, delayMs = 10_000 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      console.warn(`  falló (intento ${i} de ${attempts}): ${e.message ?? e}`);
      if (i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

/**
 * Escribe en un temporal y lo renombra al acabar. Si la descarga se corta, el fichero final no existe y la
 * próxima ejecución vuelve a descargarlo, en lugar de dar por buena una caché incompleta.
 * @param {string} path
 * @param {string | Uint8Array | import('node:stream').Readable} data
 */
export async function writeAtomic(path, data) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.part`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}
