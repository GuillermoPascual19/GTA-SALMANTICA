import { splitMesh, type Job } from './tiling';

/** Hilo aparte para repartir la ciudad en baldosas (ver TilingCrew en chunks.ts). */
const post = (data: unknown, move: Transferable[] = []) => postMessage(data, { transfer: move });
addEventListener('message', (e: MessageEvent<Job>) => {
  const parts = splitMesh(e.data);
  post(parts, parts.flatMap((p) => [p.index.buffer, ...p.attrs.map((a) => a.array.buffer)]));
});
post('listo');
