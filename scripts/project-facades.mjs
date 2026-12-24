// Proyección inversa: cada píxel del plano del muro se busca en la imagen original.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { project, CATASTRO_PARTS_FILE, CATASTRO_OUT_FILE } from './config.mjs';
import { bake } from './bake-facades.mjs';
import { combineViews, readViews } from './facade-views.mjs';
import { facing, simplifyRing } from '../src/geometry.ts';
import { parseVents, ventAt } from '../src/vents.ts';

const tau = 2 * Math.PI;
export function cameraRay(cam, x, y, z) {
  const theta = cam.heading * tau / 360;
  const dx = x - cam.x, dz = z - cam.z, dy = y - cam.eye;
  const right = dx * Math.cos(theta) + dz * Math.sin(theta);
  const ahead = dx * Math.sin(theta) - dz * Math.cos(theta);
  if (cam.model === 'pinhole') {
    if (ahead <= 0) return null;
    return [cam.cx + cam.focal * (right + (cam.skew ?? 0) * dy) / ahead, cam.cy - cam.focal * cam.aspect * (cam.verticalScale ?? 1) * dy / ahead];
  }
  const u = (1.5 + Math.atan2(right, ahead) / tau) % 1;
  const distance = Math.hypot(right, ahead);
  if (cam.model === 'cylindrical') return [u, cam.cy - cam.focal * dy / distance];
  if (cam.model !== 'equirectangular') throw Error('Modelo de cámara desconocido');
  return [u, 0.5 - Math.atan2(dy, distance) / Math.PI];
}

// Muros exteriores en el mismo orden y con la misma simplificación que el juego.
export function visibleWalls(buildings, cam) {
  const edges = [];
  for (const building of buildings) {
    const ring = facing(simplifyRing(building.r, 0.25), false);
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const a = ring.slice(j, j + 2), b = ring.slice(i, i + 2);
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const length = Math.hypot(dx, dz);
      const offset = (cam.z - a[1]) * dx - (cam.x - a[0]) * dz;
      if (offset <= 0 || !length) continue;
      const distance = Math.hypot(cam.x - a[0] - dx / 2, cam.z - a[1] - dz / 2);
      if (distance > cam.range + length / 2) continue;
      edges.push({ a, b, dx, dz, length, building, distance, offset });
    }
  }
  return edges.filter(({ a, dx, dz, length, building, distance, offset }) => {
    if (length < cam.minWidth || distance > cam.range || offset < 0.25 * distance * length) return false;
    if (cam.groups && !cam.groups.includes(building.g)) return false;
    // Descartar muros ocultos por otras huellas, incluso las que no se van a hornear.
    for (const t of [0.25, 0.5, 0.75]) {
      const rx = a[0] + dx * t - cam.x, rz = a[1] + dz * t - cam.z;
      for (const e of edges) {
        const det = rx * e.dz - rz * e.dx;
        if (Math.abs(det) < 1e-8) continue;
        const x = e.a[0] - cam.x, z = e.a[1] - cam.z;
        const s = (x * e.dz - z * e.dx) / det;
        const u = (x * rz - z * rx) / det;
        if (s > 0 && s < 0.999 && u >= 0 && u <= 1 && e.building.h > cam.eye + s * ((cam.base + building.h) / 2 - cam.eye)) return false;
      }
    }
    return true;
  });
}

export function unwrap(image, cam, wall, w, h) {
  const { data, info: { width, height } } = image;
  const rgb = Buffer.alloc(w * h * 3);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const t = (i + 0.5) / w;
    const y = cam.base + (1 - (j + 0.5) / h) * (wall.building.h - cam.base);
    const uv = cameraRay(cam, wall.a[0] + wall.dx * t, y, wall.a[1] + wall.dz * t);
    if (!uv || uv.some(v => !(v >= 0 && v < 1))) return null;
    const x = uv[0] * width, row = uv[1] * height;
    const left = Math.floor(x), top = Math.floor(row);
    const right = cam.model === 'pinhole' ? Math.min(width - 1, left + 1) : (left + 1) % width;
    for (let c = 0; c < 3; c++) {
      const sample = r => data[(r * width + left) * 3 + c] * (1 - x + left)
        + data[(r * width + right) * 3 + c] * (x - left);
      rgb[(j * w + i) * 3 + c] = Math.round(sample(top) * (1 - row + top)
        + sample(Math.min(top + 1, height - 1)) * (row - top));
    }
  }
  return rgb;
}

export function pageTarget(page) {
  if (page !== undefined && (typeof page !== 'string' || !/^[a-z0-9-]+$/.test(page) || page === 'manifest'))
    throw Error('page no válida: usa letras minúsculas, dígitos y guiones; manifest está reservado');
  return {
    manifest: 'assets-src/facades/' + (page ?? 'manifest') + '.json',
    output: 'public/facades' + (page ? '/' + page : ''),
  };
}

export function updateBatch(previous, id, entries) {
  if (!Array.isArray(previous)) throw Error('El JSON de la lámina debe ser una lista. Usa otro nombre para la cámara.');
  return previous.filter(e => e.batch !== id).concat(entries);
}

async function main(path) {
  const root = 'assets-src/facades/';
  const json = file => JSON.parse(readFileSync(file, 'utf8'));
  const cam = json(path);
  const target = pageTarget(cam.page);
  const previous = cam.preview || !existsSync(target.manifest) ? [] : json(target.manifest);
  if (!Array.isArray(previous)) throw Error('El nombre de la lámina coincide con una configuración de cámara');
  if (typeof cam.id !== 'string' || !/^[a-z0-9-]+$/.test(cam.id) || !cam.source?.trim() || !cam.license?.trim() || !/^[\w.-]+\.(jpg|webp|png)$/i.test(cam.file))
    throw Error('Se requieren id, fuente y licencia');
  const [x, z] = project(cam.lat, cam.lon);
  cam.x = x + (cam.adjustX ?? 0);
  cam.z = z + (cam.adjustZ ?? 0);
  if (![cam.x, cam.z, cam.heading, cam.eye, cam.base, cam.range, cam.minWidth, cam.ppm].every(Number.isFinite)
    || cam.ppm < 8 || cam.ppm > 64 || cam.minWidth < 1 || cam.range <= 0 || cam.base < 0)
    throw Error('Revisa la posición, orientación, escala y límites de la cámara');
  const images = await readViews(root + 'cache/', cam.sources ?? {});
  const image = images.has(cam.file) ? images.get(cam.file) : await sharp(root + 'cache/' + cam.file)
    .autoOrient().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  cam.aspect = image.info.width / image.info.height;
  // El juego sustituye algunas huellas por monumentos manuales. Probar las
  // huellas originales en un atlas aparte evita duplicar sus fachadas.
  const dir = cam.preview ? root + 'cache/' + cam.id + '/' : root;
  mkdirSync(dir, { recursive: true });
  const vents = parseVents(json('public/overrides/vents.json'));
  const buildings = cam.rawParts ? json(CATASTRO_PARTS_FILE).parts.flatMap((part, g) =>
    part.polys.map(({ r }) => ({
      g, h: Math.min(60, Math.round((part.f * 3.3 + 1) * 10) / 10),
      r: r.flatMap((lat, i) => i % 2 || i === r.length - 2 ? [] : project(lat, r[i+1])),
    }))) : json(CATASTRO_OUT_FILE).buildings.filter(b => !ventAt(b, vents));
  const entries = [];
  const composites = new Map();
  for (const wall of visibleWalls(buildings, cam)) {
    wall.building = { ...wall.building, h: Math.min(wall.building.h, cam.maxHeight ?? Infinity) };
    const height = wall.building.h - cam.base;
    const w = Math.round(wall.length * cam.ppm), h = Math.round(height * cam.ppm);
    if (height < 1 || Math.max(w, h) > 2032) continue;
    const layout = cam.layouts?.[wall.building.g];
    let rgb, balconies;
    if (layout) {
      // Una foto puede abarcar varios tramos contiguos de la misma parcela.
      const { a, b } = layout;
      const dx = b[0]-a[0], dz = b[1]-a[1], length = Math.hypot(dx,dz);
      const along = ([x,z]) => ((x-a[0])*dx + (z-a[1])*dz) / length;
      const u = along(wall.a), v = along(wall.b);
      const offset = ([x,z]) => Math.abs((x-a[0])*dz - (z-a[1])*dx) / length;
      if (u < -0.1 || v > length+0.1 || offset(wall.a) > 0.25 || offset(wall.b) > 0.25 || v <= u) continue;
      const full = Math.round(length * cam.ppm);
      const left = Math.max(0, Math.min(full-w, Math.round(u * cam.ppm)));
      const key = wall.building.g + '/' + h;
      if (!composites.has(key)) composites.set(key, combineViews(images, layout, full, h));
      const pixels = composites.get(key);
      rgb = await sharp(pixels, { raw: { width: full, height: h, channels: 3 } })
        .extract({ left, top: 0, width: w, height: h }).sharpen({ sigma: 1, m1: 0.2, m2: 0.65 }).raw().toBuffer();
      // Un extremo recortado por una división catastral no necesita barandilla lateral.
      const local = t => Math.round((t * length - u) / (v-u) * 10000) / 10000;
      const spans = layout.balconies.map(([l, r, depth]) =>
        [Math.max(0, local(l)), Math.min(1, local(r)), depth]
      ).filter(([l, r]) => r > l);
      balconies = { floors: layout.floors, spans, rail: layout.rail, panel: layout.panel };
    } else rgb = unwrap(image, cam, wall, w, h);
    if (!rgb) continue;
    const file = (cam.page ? cam.page + '-' : '') + cam.id + '-' + wall.building.g + '-' + entries.length + '.webp';
    await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 95 }).toFile(dir + file);
    entries.push({ batch: cam.id, name: cam.name + ' · ' + wall.building.g, file, balconies,
      a: wall.a, b: wall.b, base: cam.base, height, ppm: cam.ppm,
      corners: [[0,0],[w-1,0],[w-1,h-1],[0,h-1]],
      source: layout ? cam.source + ' ' + [...new Set(layout.views.map(view => cam.sources[view.file]))].join(' ') : cam.source,
      license: cam.license, originals: cam.originals, method: cam.method });
  }
  if (!entries.length) throw Error('Ningún muro completo visible. Revisa la cámara y la selección.');
  if (cam.preview) {
    await bake(entries, dir, job => dir + job.file);
    if (cam.page) writeFileSync(dir + 'entries.json', JSON.stringify(entries, null, 1) + '\n');
  } else {
    const list = updateBatch(previous, cam.id, entries);
    await bake(list, target.output);
    writeFileSync(target.manifest, JSON.stringify(list, null, 1) + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
