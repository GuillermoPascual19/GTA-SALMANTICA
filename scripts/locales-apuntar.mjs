// Apunta lo visto en Street View. Lee por la entrada estándar una línea por local de la última lista (`npm run locales`):
//   3 Texto del rótulo | fondo tinta letra | clase     (lo que se deje vacío se queda como en OSM)
//   7 x                                                ha cerrado o no tiene local a la calle
//   +120.5,-88 Texto | rótulo | clase                  local que no está en OSM, por su posición
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { parseNote, readNotes, writeNotes } from './locales.mjs';

const ids = await readFile('test-results/locales/calle.json', 'utf8').then(JSON.parse, () => []);
const notes = await readNotes();
let saved = 0, bad = 0;
for (const line of (await text(process.stdin)).split('\n')) {
  const m = /^\s*(\S+)\s+(.+?)\s*$/.exec(line);
  if (!m) continue;
  try {
    const id = /^\d{1,3}$/.test(m[1]) ? ids[m[1]] : m[1];
    if (!/^([nwr]\d+|\+-?[\d.]+,-?[\d.]+)$/.test(id ?? '')) throw new Error(`No hay local «${m[1]}»`);
    parseNote(m[2]);
    notes[id] = m[2];
    saved++;
  } catch (e) { bad++; console.error(e.message); }
}
await writeNotes(notes);
console.log(`${saved} locales apuntados${bad ? `, ${bad} con errores` : ''}. Total: ${Object.keys(notes).length}`);
process.exitCode = bad ? 1 : 0;
