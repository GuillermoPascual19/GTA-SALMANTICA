// Modelo de superficies (MDS05) y del terreno (MDT05) del IGN en la misma rejilla UTM de 5 m.
// El MDT es el suelo desnudo; el MDS es lo que vio el LiDAR desde el aire: tejados, copas y tableros de
// puente. build-city.mjs los cruza para sacar a qué altura va de verdad cada puente sobre el río.
// Fuente: MDS05 y MDT05 © Instituto Geográfico Nacional, licencia compatible con CC BY 4.0 (scne.es).
import { CENTER, HALF_SIZE_M, MDS_RAW_FILE, MDT_UTM_RAW_FILE } from './config.mjs';
import { downloadTiff, exists, retry, writeAtomic } from './http.mjs';
import { latLonToUtm30 } from './utm.mjs';

const MDS_WCS = 'https://wcs-mds.idee.es/mds?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=mds05&FORMAT=image/tiff';
// mismo servicio que scripts/terrain.mjs, pero en UTM para que las dos rejillas coincidan celda a celda
const MDT_WCS =
  'https://servicios.idee.es/wcs-inspire/mdt?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=Elevacion25830_5&FORMAT=image/tiff';

const force = process.argv.includes('--force');

// los puentes están todos dentro de la zona jugable; 100 m de margen
const R = HALF_SIZE_M + 100;
const [E, N] = latLonToUtm30(CENTER.lat, CENTER.lon);
// múltiplos de 5 m para que el servidor no remuestree
const snap = (v) => Math.round(v / 5) * 5;
const box = `&SUBSET=x(${snap(E - R)},${snap(E + R)})&SUBSET=y(${snap(N - R)},${snap(N + R)})`;

async function download(name, url, file) {
  if (!force && (await exists(file))) {
    console.log(`Usando ${file} en caché. --force para volver a descargar.`);
    return;
  }
  console.log(`Descargando el ${name} del IGN...`);
  try {
    const buf = await retry(() => downloadTiff(url + box));
    await writeAtomic(file, buf);
    console.log(`  ${file} (${(buf.length / 1e6).toFixed(2)} MB)`);
  } catch {
    console.error(`No se pudo descargar el ${name}. Los puentes usarán una altura estimada.`);
    process.exit(1);
  }
}

await download('MDS05', MDS_WCS, MDS_RAW_FILE);
await download('MDT05 (UTM)', MDT_WCS, MDT_UTM_RAW_FILE);
