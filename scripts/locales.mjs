// Negocios a pie de calle: junta los de OpenStreetMap con lo apuntado a mano en data/locales.json y escribe
// public/city/locales.json. Opcional: sin él la ciudad sale con los bajos sin nombre.
//   node scripts/locales.mjs [--force]   descarga (si no hay copia) y genera
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { BBOX, HALF_SIZE_M, LOCALES_FILE, LOCALES_OUT_FILE, LOCALES_RAW_FILE, OVERPASS_ENDPOINTS, project } from './config.mjs';
import { exists, request, retry, writeAtomic } from './http.mjs';
import { brandStyle } from './locales-marcas.mjs';
import { KINDS, parseRotulo } from '../src/build/rotulo.ts';

const QUERY = `[out:json][timeout:180][bbox:${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}];
(nwr["shop"]["name"];nwr["amenity"]["name"];nwr["tourism"~"^(hotel|hostel|guest_house)$"]["name"];
nwr["office"]["name"];nwr["craft"]["name"];nwr["leisure"~"^(fitness_centre|amusement_arcade|adult_gaming_centre)$"]["name"];);
out center tags;`;

const SHOP = {
  moda: 'clothes shoes boutique bag jewelry watches fashion_accessories leather tailor fabric wedding wool haberdashery sports outdoor',
  pan: 'bakery pastry confectionery chocolate', regalo: 'gift toys florist art antiques craft pottery interior_decoration houseware furniture variety_store second_hand party',
  mercado: 'supermarket convenience butcher greengrocer seafood deli cheese frozen_food farm health_food wine alcohol beverages food dairy spices nuts tea coffee',
  pelo: 'hairdresser beauty cosmetics perfumery tattoo massage hairdresser_supply', libros: 'books stationery copyshop newsagent kiosk music comics',
  estanco: 'tobacco e-cigarette', loteria: 'lottery bookmaker', tecno: 'mobile_phone computer electronics hifi video_games photo appliance camera repair',
  salud: 'optician hearing_aids medical_supply chemist herbalist nutrition_supplements orthopedics', oficina: 'travel_agency estate_agent insurance money_lender laundry dry_cleaning',
};
const SHOPS = new Map(Object.entries(SHOP).flatMap(([k, l]) => l.split(' ').map((s) => [s, k])));
const AMENITY = {
  bar: 'bar', pub: 'bar', nightclub: 'bar', cafe: 'cafe', ice_cream: 'cafe', restaurant: 'comer', fast_food: 'comer', pharmacy: 'farmacia', bank: 'banco',
  bureau_de_change: 'banco', cinema: 'otro', theatre: 'otro', dentist: 'salud', clinic: 'salud', doctors: 'salud', veterinary: 'salud', driving_school: 'oficina',
  language_school: 'oficina', post_office: 'oficina', gambling: 'loteria', casino: 'loteria',
};
/** Oficinas que suelen estar a pie de calle; las demás (abogados, empresas...) están en un piso y no tienen rótulo. */
const OFFICE = new Set(['estate_agent', 'insurance', 'travel_agent', 'employment_agency', 'telecommunication', 'financial', 'energy_supplier']);

/** Clase de negocio según sus etiquetas de OSM, o null si no tiene local a la calle. */
export function kindOf(t) {
  if (t.disused || t.shop === 'vacant' || t.shop === 'no' || (+t.level || 0) >= 1 || (+t.level || 0) < 0) return null;
  if (t.shop) return SHOPS.get(t.shop) ?? 'otro';
  if (t.amenity) return AMENITY[t.amenity] ?? null;
  if (t.tourism) return 'hotel';
  if (t.leisure) return 'otro';
  if (t.craft) return 'otro';
  return OFFICE.has(t.office) ? 'oficina' : null;
}

/** Nota de data/locales.json: `texto | rótulo | clase` (lo que falte se queda como estaba) o `x` si ha cerrado. */
export function parseNote(note) {
  if (note.trim() === 'x') return { gone: true };
  const [text = '', style = '', kind = '', ...rest] = note.split('|').map((s) => s.trim());
  if (rest.length) throw new Error(`Nota «${note}»: sobran campos (texto | rótulo | clase)`);
  if (style) parseRotulo(style);
  if (kind && !KINDS.includes(kind)) throw new Error(`Nota «${note}»: clase desconocida «${kind}» (${KINDS.join(', ')})`);
  if (!text && !style && !kind) throw new Error('Nota vacía');
  return { gone: false, text, style, kind };
}

const key = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

/** Elementos de OSM + notas → lista de locales con posición en metros. */
export function buildLocales(elements, notes) {
  const out = [], seen = new Map();
  for (const e of elements) {
    const t = e.tags ?? {}, at = e.center ?? e, id = e.type[0] + e.id;
    const note = Object.hasOwn(notes, id) ? parseNote(notes[id]) : null;
    const kind = note?.kind || kindOf(t);
    if (note?.gone || !kind || !(t.name || note?.text) || !Number.isFinite(at.lat)) continue;
    const [x, z] = project(at.lat, at.lon);
    if (Math.abs(x) > HALF_SIZE_M || Math.abs(z) > HALF_SIZE_M) continue;
    const n = note?.text || t.name.replace(/\s+/g, ' ').trim();
    // el mismo negocio dibujado dos veces (como punto y como edificio)
    const twins = seen.get(key(n)) ?? [];
    if (twins.some((o) => Math.hypot(o.x - x, o.z - z) < 25)) continue;
    const l = { id, n, k: kind, x, z };
    const s = note?.style || brandStyle(t.brand ?? n);
    if (s) l.s = s;
    if (t['addr:street']) l.st = t['addr:street'];
    if (t['addr:housenumber']) l.no = t['addr:housenumber'];
    seen.set(key(n), [...twins, l]);
    out.push(l);
  }
  // locales que faltan en OSM: la clave es su posición, «+x,z»
  for (const [id, code] of Object.entries(notes)) {
    if (id[0] !== '+') continue;
    const [x, z] = id.slice(1).split(',').map(Number), note = parseNote(code);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !note.text) throw new Error(`Local nuevo «${id}»: hacen falta «+x,z» y un texto`);
    out.push({ id, n: note.text, k: note.kind || 'otro', x, z, ...(note.style && { s: note.style }) });
  }
  return out;
}

export const readNotes = () => readFile(LOCALES_FILE, 'utf8').then(JSON.parse, (e) => { if (e.code === 'ENOENT') return {}; throw e; });
export const writeNotes = (notes) => writeFile(LOCALES_FILE, `{\n${Object.keys(notes).sort().map((k) => `${JSON.stringify(k)}: ${JSON.stringify(notes[k])}`).join(',\n')}\n}\n`);

async function download() {
  const errors = [];
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      const res = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(QUERY), timeoutMs: 200_000 });
      const j = await res.json();
      if (!Array.isArray(j.elements) || !j.elements.length) throw new Error('respuesta vacía');
      return j;
    } catch (e) { errors.push(`${url}: ${e.message ?? e}`); }
  }
  throw new Error(errors.join(' · '));
}

export async function generate(force = false) {
  if (force || !(await exists(LOCALES_RAW_FILE))) await writeAtomic(LOCALES_RAW_FILE, JSON.stringify(await retry(download, { attempts: 2, delayMs: 15_000 })));
  const { elements } = JSON.parse(await readFile(LOCALES_RAW_FILE, 'utf8')), notes = await readNotes();
  const items = buildLocales(elements, notes);
  await writeAtomic(LOCALES_OUT_FILE, JSON.stringify({ meta: { attribution: '© colaboradores de OpenStreetMap (ODbL)' }, items }));
  return items;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const items = await generate(process.argv.includes('--force'));
  const by = {};
  for (const l of items) by[l.k] = (by[l.k] ?? 0) + 1;
  console.log(`${items.length} locales con nombre, ${items.filter((l) => l.s).length} con rótulo propio. ${Object.entries(by).sort((a, b) => b[1] - a[1]).map((e) => e.join(' ')).join(', ')}`);
}
