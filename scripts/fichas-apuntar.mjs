// Apunta las fichas de la última lámina. Lee líneas `número ficha` por la entrada estándar (o `referencia ficha`), las
// valida y las guarda ordenadas en data/fichas.json. `número =n` copia la ficha de otra línea; `número ?` lo deja marcado como
// «sin foto útil»: sigue con el aspecto por defecto hasta que alguien lo mire en Street View (--dudosas en la lámina).
// Uso: node scripts/fichas-apuntar.mjs <<< '0 p 3b cpc'
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { readFichas, writeFichas } from './fichas-taller.mjs';
import { parseFicha } from '../src/build/ficha.ts';

const sheet = await readFile('test-results/fichas/lamina.json', 'utf8').then(JSON.parse, () => []);
const fichas = await readFichas();
let saved = 0, bad = 0;
for (const line of (await text(process.stdin)).split(/\n|;/)) {
  const m = /^\s*(\S+)\s+(.+?)\s*$/.exec(line);
  if (!m) continue;
  try {
    const refOf = (k) => (/^\d{1,3}$/.test(k) ? sheet[k] : k);
    const ref = refOf(m[1]), code = m[2][0] === '=' ? fichas[refOf(m[2].slice(1))] : m[2];
    if (!/^[0-9A-Z]{12,14}$/.test(ref ?? '')) throw new Error(`No hay edificio «${m[1]}»`);
    if (code !== '?') parseFicha(code ?? '');
    fichas[ref] = code;
    saved++;
  } catch (e) { bad++; console.error(e.message); }
}
await writeFichas(fichas);
console.log(`${saved} fichas guardadas${bad ? `, ${bad} con errores` : ''}. Total: ${Object.keys(fichas).length}`);
process.exitCode = bad ? 1 : 0;
