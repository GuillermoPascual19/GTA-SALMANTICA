// Descarga de OpenStreetMap (vía Overpass) todo lo necesario para la zona jugable.
// Datos © colaboradores de OpenStreetMap, licencia ODbL.
import { stat } from 'node:fs/promises';
import { BBOX, OVERPASS_ENDPOINTS, RAW_FILE } from './config.mjs';
import { request, retry, writeAtomic } from './http.mjs';

const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;

const query = `
[out:json][timeout:180][bbox:${b}];
(
  way["highway"];
  node["highway"~"^(traffic_signals|crossing|stop|give_way)$"];
  node["traffic_calming"];
  way["traffic_calming"];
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
  node["natural"="tree"];
  way["natural"="tree_row"];
  way["barrier"="city_wall"];
  way["historic"="citywalls"];
  way["barrier"~"^(retaining_wall|wall)$"];
  node["barrier"~"^(gate|entrance|lift_gate|swing_gate|sally_port|bollard|cycle_barrier|kissing_gate|turnstile)$"];
  node["historic"~"^(monument|memorial|statue|wayside_cross)$"];
  node["tourism"="artwork"];
  node["amenity"="fountain"];
  way["amenity"="fountain"];
);
out geom qt;
`;

async function fetchFrom(endpoint) {
  const res = await request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(query),
    timeoutMs: 200_000, // algo más que el límite que le damos a Overpass en la consulta (180 s)
  });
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
  } catch {}
}

/** Prueba los servidores en orden y se queda con el primero que responda. */
async function fetchAny() {
  const errors = [];
  for (const ep of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Descargando de ${ep}...`);
      return await fetchFrom(ep);
    } catch (e) {
      errors.push(`${ep}: ${e.message ?? e}`);
    }
  }
  throw new Error(errors.join(' · '));
}

let data;
try {
  data = await retry(fetchAny, { attempts: 2, delayMs: 15_000 });
} catch (e) {
  console.error(`No se pudo descargar OSM: ${e.message}`);
  process.exit(1);
}

await writeAtomic(RAW_FILE, JSON.stringify(data));
console.log(`Guardado ${RAW_FILE}: ${data.elements.length} elementos.`);
