// Descarga los edificios del Catastro (INSPIRE, municipio 37900) y extrae las partes de
// edificio de la zona jugable con su número de plantas.
// Fuente: Dirección General del Catastro. El fichero original nunca se publica: solo se usa
// en la compilación y se transforma (huellas recortadas, alturas estimadas por plantas).
import { rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { BBOX, CATASTRO_ZIP_URL, CATASTRO_RAW_DIR, CATASTRO_PARTS_FILE } from './config.mjs';
import { exists, request, retry, writeAtomic } from './http.mjs';
import { utm30ToLatLon } from './utm.mjs';

const force = process.argv.includes('--force');
const zipFile = join(CATASTRO_RAW_DIR, 'buildings.zip');

if (!force && (await exists(CATASTRO_PARTS_FILE))) {
  console.log(`Usando ${CATASTRO_PARTS_FILE} en caché. --force para volver a descargar.`);
  process.exit(0);
}

if (force || !(await exists(zipFile))) { // --keep-zip conserva el zip para pruebas locales
  console.log(`Descargando ${CATASTRO_ZIP_URL}...`);
  try {
    await retry(async () => {
      const res = await request(CATASTRO_ZIP_URL, { timeoutMs: 600_000 });
      await writeAtomic(zipFile, Readable.fromWeb(res.body));
    });
  } catch {
    console.error('No se pudo descargar el Catastro.');
    process.exit(1);
  }
}

// Margen de 150 m alrededor de la zona jugable
const M = 150 / 111_320;
const inBox = (lat, lon) =>
  lat >= BBOX.south - M && lat <= BBOX.north + M && lon >= BBOX.west - M * 1.33 && lon <= BBOX.east + M * 1.33;

/** "x y x y ..." en UTM 30 -> [lat, lon, lat, lon, ...] con 7 decimales (~1 cm). */
function parsePosList(s) {
  const v = s.trim().split(/\s+/).map(Number);
  const out = [];
  for (let i = 0; i + 1 < v.length; i += 2) {
    const [lat, lon] = utm30ToLatLon(v[i], v[i + 1]);
    out.push(Math.round(lat * 1e7) / 1e7, Math.round(lon * 1e7) / 1e7);
  }
  return out;
}

/** Año de construcción y uso de cada edificio (referencia -> [año, letra]); 0 y '' si no constan. */
const USES = { '1_residential': 'r', '2_agriculture': 'i', '3_industrial': 'i', '4_1_office': 'o', '4_2_retail': 's', '4_3_publicServices': 'p' };
const info = {};
function handleBuilding(xml) {
  const ref = xml.match(/gml:id="ES\.SDGC\.BU\.([^"]+)"/)?.[1];
  if (!ref) return;
  const year = Number(xml.match(/<bu-core2d:end>(\d{4})-/)?.[1] ?? 0);
  const use = USES[xml.match(/<bu-ext2d:currentUse>([^<]+)</)?.[1]] ?? '';
  if (year || use) info[ref] = [year >= 1400 && year <= 2100 ? year : 0, use];
}

const PART_END = '</bu-ext2d:BuildingPart>';
const parts = [];
let seen = 0;

function handlePart(xml) {
  seen++;
  const id = xml.match(/gml:id="ES\.SDGC\.BU\.([^"]+)"/)?.[1];
  const floorsTxt = xml.match(/<bu-ext2d:numberOfFloorsAboveGround>(\d+)</)?.[1];
  const floors = floorsTxt == null ? 0 : Number(floorsTxt);
  if (!id || !(floors > 0)) return; // 0 plantas: patios, porches o construcciones bajo rasante
  const polys = [];
  for (const patch of xml.split('<gml:PolygonPatch>').slice(1)) {
    const ext = patch.match(/<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]+)</)?.[1];
    if (!ext) continue;
    const r = parsePosList(ext);
    if (r.length < 8 || !inBox(r[0], r[1])) continue;
    const holes = [...patch.matchAll(/<gml:interior>[\s\S]*?<gml:posList[^>]*>([^<]+)</g)].map((m) => parsePosList(m[1]));
    polys.push({ r, holes });
  }
  if (polys.length) parts.push({ id, f: floors, polys });
}

/** Recorre un GML del zip elemento a elemento, sin cargarlo entero en memoria. Devuelve el código de salida de unzip. */
async function eachElement(pattern, end, handle) {
  const unzip = spawn('unzip', ['-p', zipFile, pattern], { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = new Promise((r) => unzip.on('close', r));
  unzip.stdout.setEncoding('latin1'); // el GML viene en ISO-8859-1
  let buf = '';
  for await (const chunk of unzip.stdout) {
    buf += chunk;
    let i;
    while ((i = buf.indexOf(end)) >= 0) {
      handle(buf.slice(0, i));
      buf = buf.slice(i + end.length);
    }
  }
  return closed;
}

console.log('Leyendo las partes de edificio...');
const code = await eachElement('*.buildingpart.gml', PART_END, handlePart);
if (code !== 0 || seen === 0) {
  console.error(`No se pudo leer el GML del Catastro (unzip salió con ${code}, ${seen} partes).`);
  process.exit(1);
}

// Sin año ni uso la ciudad sale igual, solo que con aspecto menos afinado: no es motivo para fallar
if ((await eachElement('*.building.gml', '</bu-ext2d:Building>', handleBuilding)) !== 0) console.warn('No se pudieron leer el año y el uso de los edificios.');
const refs = new Set(parts.map((p) => p.id.replace(/_part\d+$/, '')));
const buildings = Object.fromEntries(Object.entries(info).filter(([ref]) => refs.has(ref)));

await writeAtomic(
  CATASTRO_PARTS_FILE,
  JSON.stringify({ accessed: new Date().toISOString().slice(0, 10), source: CATASTRO_ZIP_URL, parts, buildings }),
);
// El original no se guarda ni se publica: solo queda el extracto transformado de la zona.
if (!process.argv.includes('--keep-zip')) await rm(zipFile, { force: true });
console.log(`Guardado ${CATASTRO_PARTS_FILE}: ${parts.length} partes en la zona (de ${seen} en el municipio).`);
