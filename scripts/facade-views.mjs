import sharp from 'sharp';
import { rectify } from './facade-image.mjs';

// Las líneas de forjado son puntos de control compartidos entre plantas.
// Se recorta cada plano por separado para compensar el paralaje de los vuelos.
export function combineViews(images, { floors, views }, width, height) {
  const result = Buffer.alloc(width * height * 3);
  const covered = new Uint8Array(width * height);
  for (const { file, lines, start = 0, span = [0, 1], band = [0, 1], feather = 0 } of views) {
    const x0 = Math.round(span[0] * width), x1 = Math.round(span[1] * width);
    if (!(x0 >= 0 && x1 <= width && x1 - x0 >= 2 && start >= 0 && start + lines.length - 1 <= floors
      && band[0] >= 0 && band[0] < band[1] && band[1] <= 1 && feather >= 0 && images.has(file)))
      throw Error('Tramo fuera de la fachada: ' + file);
    for (let i = 1; i < lines.length; i++) {
      const top = lines[i - 1], bottom = lines[i];
      const corners = [top.slice(0, 2), top.slice(2), bottom.slice(2), bottom.slice(0, 2)];
      const y0 = Math.round((start + i - 1) * height / floors);
      const y1 = Math.round((start + i) * height / floors);
      const patch = rectify(images.get(file), corners, x1 - x0, y1 - y0);
      // Las vistas posteriores sustituyen la parte tapada. Fundir sólo en
      // los bordes interiores para no duplicar los barrotes y los marcos.
      const from = y0 + Math.round(band[0] * (y1-y0));
      const to = y0 + Math.round(band[1] * (y1-y0));
      for (let y = from; y < to; y++) for (let x = x0; x < x1; x++) {
        const index = y * width + x;
        const src = ((y - y0) * (x1 - x0) + x - x0) * 3;
        const edge = Math.min(x0 ? x-x0 : width, x1 < width ? x1-1-x : width,
          from > y0 ? y-from : height, to < y1 ? to-1-y : height);
        const alpha = covered[index] && feather ? Math.min(1, (edge + 1) / feather) : 1;
        for (let c = 0; c < 3; c++) {
          const p = 3 * index + c;
          result[p] = Math.round(result[p] * (1 - alpha) + patch[src + c] * alpha);
        }
        covered[index] = 1;
      }
    }
  }
  if (covered.includes(0)) throw Error('Hay zonas sin cubrir en la fachada');
  return result;
}

export async function readViews(dir, sources) {
  const images = new Map();
  for (const [file, source] of Object.entries(sources)) {
    if (!/^[\w-]+\.jpg$/i.test(file) || !source.trim()) throw Error('Revisa el original y la fuente de ' + file);
    const { data, info } = await sharp(dir + file).autoOrient().removeAlpha().toColourspace('srgb')
      .raw().toBuffer({ resolveWithObject: true });
    images.set(file, { data, info, width: info.width, height: info.height });
  }
  return images;
}
