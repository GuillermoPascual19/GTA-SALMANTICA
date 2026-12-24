// Servidor del taller de fichas (tools/fichas.html): solo existe en `vite dev`, no en la web publicada.
//   GET /__fichas  → { edificios, fichas }, con los edificios en orden de trabajo
//   PUT /__fichas  ← { ref, ficha } (ficha null la borra); valida y escribe data/fichas.json
import { readFile, writeFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { FICHAS_FILE, INDEX_FILE } from './config.mjs';
import { toLatLon } from './fichas-indice.mjs';
import { workOrder } from './fichas-orden.mjs';

export const readFichas = () => readFile(FICHAS_FILE, 'utf8').then(JSON.parse, (e) => { if (e.code === 'ENOENT') return {}; throw e; });
export const writeFichas = (fichas) => writeFile(FICHAS_FILE,
  `{\n${Object.keys(fichas).sort().map((k) => `${JSON.stringify(k)}: ${JSON.stringify(fichas[k])}`).join(',\n')}\n}\n`);

export function fichasPlugin() {
  return {
    name: 'taller-de-fichas',
    apply: 'serve',
    configureServer(server) {
      let queue = Promise.resolve();
      server.middlewares.use('/__fichas', async (req, res) => {
        const send = (status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
        try {
          if (req.method === 'GET') {
            const edificios = workOrder(JSON.parse(await readFile(INDEX_FILE, 'utf8'))).map((e) => ({ ...e, latlon: toLatLon(e.x, e.z) }));
            return send(200, { edificios, fichas: await readFichas() });
          }
          // otra web abierta en el navegador no debe poder escribir en el repositorio
          if (req.method !== 'PUT' || req.headers['sec-fetch-site'] !== 'same-origin') return send(403, { error: 'No permitido' });
          const { ref, ficha } = JSON.parse(await text(req));
          if (!/^[0-9A-Z]{12,14}$/.test(ref)) return send(400, { error: 'Referencia no válida' });
          if (ficha !== null && ficha !== '?') {
            const { parseFicha } = await server.ssrLoadModule('/src/build/ficha.ts');
            try { parseFicha(ficha); } catch (e) { return send(400, { error: e.message }); }
          }
          // de uno en uno: dos guardados seguidos no se pisan
          const job = queue.then(async () => {
            const fichas = await readFichas();
            if (ficha === null) delete fichas[ref]; else fichas[ref] = ficha;
            await writeFichas(fichas);
          });
          queue = job.catch(() => {});
          await job;
          return send(200, { ok: true });
        } catch (e) { return send(500, { error: e.message }); }
      });
    },
  };
}
