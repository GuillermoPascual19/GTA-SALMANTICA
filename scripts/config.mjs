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
export const CATASTRO_OUT_FILE = 'public/city/catastro.json';

// Relieve: MDT de 5 m del IGN (LiDAR, CC BY 4.0) por su servicio WCS.
export const TERRAIN_WCS =
  'https://servicios.idee.es/wcs-inspire/mdt?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=Elevacion4258_5&FORMAT=image/tiff';
export const TERRAIN_RAW_FILE = 'data/raw/mdt05.tif';
export const TERRAIN_OUT_FILE = 'public/city/terrain.json';
/** Margen del relieve fuera de la zona jugable (el suelo de alrededor también sube y baja). */
export const TERRAIN_MARGIN_M = 400;
export const TERRAIN_STEP_M = 8;
export { M_PER_DEG_LAT, M_PER_DEG_LON };
