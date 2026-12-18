// Descarga de OpenStreetMap (vía Overpass) todo lo necesario para la zona jugable.
// Datos © colaboradores de OpenStreetMap, licencia ODbL.
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BBOX, OVERPASS_ENDPOINTS, RAW_FILE } from './config.mjs';

const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;

const query = `
[out:json][timeout:180][bbox:${b}];
(
  way["highway"];
  way["building"];
  relation["building"]["type"="multipolygon"];
  way["building:part"];
  way["natural"="water"];
  relation["natural"="water"];
  way["waterway"="riverbank"];
  relation["waterway"="riverbank"];
  way["waterway"="river"];
  way["leisure"~"^(park|garden|pitch|playground)$"];
  relation["leisure"~"^(park|garden)$"];
  way["landuse"~"^(grass|forest|meadow|recreation_ground|village_green)$"];
  way["natural"~"^(wood|scrub|grassland)$"];
  way["bridge"]["man_made"="bridge"];
  node["place"~"^(neighbourhood|quarter|suburb)$"];
  way["place"~"^(neighbourhood|quarter|suburb)$"];
  node["tourism"~"^(attraction|museum|viewpoint)$"]["name"];
  way["tourism"~"^(attraction|museum)$"]["name"];
  way["historic"]["name"];
  relation["historic"]["name"];
  way["amenity"="place_of_worship"]["name"];
  relation["amenity"="place_of_worship"]["name"];
);
out geom qt;
`;

async function fetchFrom(endpoint) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'salmantica-city-builder/0.1',
    },
    body: 'data=' + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`${endpoint} respondió ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json.elements) || json.elements.length === 0) {
    throw new Error(`${endpoint} devolvió una respuesta vacía`);
  }
  return json;
}

const force = process.argv.includes('--force');
if (!force) {
  try {
    const s = await stat(RAW_FILE);
    console.log(`Usando ${RAW_FILE} en caché (${(s.size / 1e6).toFixed(1)} MB). --force para volver a descargar.`);
    process.exit(0);
  } catch {
    // no hay caché: se descarga a continuación
  }
}

let data;
const errors = [];
for (let attempt = 0; attempt < 2 && !data; attempt++) {
  for (const ep of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Descargando de ${ep}...`);
      data = await fetchFrom(ep);
      break;
    } catch (e) {
      errors.push(String(e.message ?? e));
      console.warn(`  falló: ${e.message ?? e}`);
    }
  }
  if (!data) await new Promise((r) => setTimeout(r, 15_000));
}
if (!data) {
  console.error('No se pudo descargar OSM:\n' + errors.join('\n'));
  process.exit(1);
}

await mkdir(dirname(RAW_FILE), { recursive: true });
await writeFile(RAW_FILE, JSON.stringify(data));
console.log(`Guardado ${RAW_FILE}: ${data.elements.length} elementos.`);
