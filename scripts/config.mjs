// Zona jugable de la fase 1: un cuadrado centrado en la Plaza Mayor.
// Incluye el casco histórico, las Catedrales, el Huerto de Calixto y Melibea,
// el Puente Romano y la otra orilla del Tormes.

export const CENTER = { lat: 40.96503, lon: -5.66405 }; // Plaza Mayor
export const HALF_SIZE_M = 1100;

const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);

export const BBOX = {
  south: CENTER.lat - HALF_SIZE_M / M_PER_DEG_LAT,
  north: CENTER.lat + HALF_SIZE_M / M_PER_DEG_LAT,
  west: CENTER.lon - HALF_SIZE_M / M_PER_DEG_LON,
  east: CENTER.lon + HALF_SIZE_M / M_PER_DEG_LON,
};

/** Proyección local en metros: x hacia el este, z hacia el sur (convención three.js). */
export function project(lat, lon) {
  return [
    Math.round((lon - CENTER.lon) * M_PER_DEG_LON * 10) / 10,
    Math.round(-(lat - CENTER.lat) * M_PER_DEG_LAT * 10) / 10,
  ];
}

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export const RAW_FILE = 'data/raw/osm.json';
export const OUT_FILE = 'public/city/city.json';

// Catastro INSPIRE (edificios). Salamanca es el municipio catastral 37900.
// Solo se descarga en la compilación; el navegador nunca habla con el Catastro.
export const CATASTRO_ZIP_URL =
  'https://www.catastro.hacienda.gob.es/INSPIRE/Buildings/37/37900-SALAMANCA/A.ES.SDGC.BU.37900.zip';
export const CATASTRO_RAW_DIR = 'data/raw/catastro';
export const CATASTRO_PARTS_FILE = 'data/raw/catastro-parts.json';
// Fichas de fachada (versionadas) e índice de edificios para el taller (tools/fichas.html).
export const FICHAS_FILE = 'data/fichas.json';
export const INDEX_FILE = 'data/raw/edificios.json';
// Negocios: descarga de OSM, notas a mano (versionadas) y resultado para el juego.
export const LOCALES_RAW_FILE = 'data/raw/locales.json';
export const LOCALES_FILE = 'data/locales.json';
export const LOCALES_OUT_FILE = 'public/city/locales.json';
export const CATASTRO_OUT_FILE = 'public/city/catastro.json';

// LiDAR del IGN en UTM (scripts/mds.mjs): superficie y terreno, para medir los tableros de los puentes.
export const MDS_RAW_FILE = 'data/raw/mds05.tif';
export const MDT_UTM_RAW_FILE = 'data/raw/mdt05-utm.tif';
export const TERRAIN_OUT_FILE = 'public/city/terrain.json';
