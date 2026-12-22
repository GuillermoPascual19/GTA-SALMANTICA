import { expect, it } from 'vitest';
import { rectify, relief } from '../../../scripts/facade-image.mjs';
import { pack, pageIndex, pageNames, parseEntry, toLocal } from '../../../scripts/bake-facades.mjs';

it('láminas: las listas son láminas, los objetos (cámaras) no, y el índice omite las vacías', () => {
  const data: Record<string, unknown> = { manifest: [1], 'calle-x': [1], camara: { lat: 1 }, vacia: [] };
  const pages = pageNames(['manifest.json', 'calle-x.json', 'camara.json', 'vacia.json', 'nota.txt'], (n: string) => data[n]);
  expect(pages).toEqual(['', 'calle-x', 'vacia']);
  expect(pageIndex(pages, (p: string) => (p === 'vacia' ? 0 : 1))).toEqual(['facades/', 'facades/calle-x/']);
  expect(() => pageNames(['../mal.json'], () => [])).toThrow(/no válido/);
});

const entry = {
  name: 'Prueba', file: 'prueba.jpg', a: [0, 0], b: [10, 0], height: 5, corners: [[0, 0], [9, 0], [9, 9], [0, 9]],
  source: 'Autor', license: 'CC BY-SA 4.0', url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Prueba.jpg',
};

it('manifiesto: valida cada entrada y calcula su tamaño en píxeles', () => {
  expect(parseEntry(entry, 0)).toMatchObject({ w: 240, h: 120 });
  expect(() => parseEntry({ ...entry, license: '' }, 0)).toThrow(/license/);
  expect(() => parseEntry({ ...entry, file: '../secreto.jpg' }, 0)).toThrow(/file/);
  expect(() => parseEntry({ ...entry, url: 'https://ejemplo.com/a.jpg' }, 0)).toThrow(/url/);
  expect(() => parseEntry({ ...entry, url: 'http://upload.wikimedia.org/a.jpg' }, 0)).toThrow(/url/);
  expect(() => parseEntry({ ...entry, b: [0.2, 0] }, 0)).toThrow(/1 m/);
  expect(() => parseEntry({ ...entry, height: 500 }, 0)).toThrow(/height/);
});

it('manifiesto: acepta posiciones en lat/lon y las proyecta como la ciudad', () => {
  const [x, z] = toLocal({ lat: 40.96503, lon: -5.66405 });
  expect(Math.abs(x) + Math.abs(z)).toBe(0);
  expect(toLocal({ lat: 40.96503, lon: -5.66405 + 0.001 })[0]).toBeCloseTo(84, 0);
  expect(() => toLocal({ lat: 'x' })).toThrow();
});

it('atlas: coloca las fotos sin solaparse y respeta el límite', () => {
  const jobs = [{ w: 100, h: 50 }, { w: 100, h: 80 }, { w: 100, h: 20 }] as { w: number; h: number; x?: number; y?: number }[];
  const { width, height } = pack(jobs, 256, 4);
  expect(width).toBeLessThanOrEqual(256);
  const boxes = jobs.map((j) => [j.x!, j.y!, j.x! + j.w + 8, j.y! + j.h + 8]);
  for (const [i, p] of boxes.entries()) for (const q of boxes.slice(i + 1))
    expect(p[2] <= q[0] || q[2] <= p[0] || p[3] <= q[1] || q[3] <= p[1]).toBe(true);
  expect(Math.max(...boxes.map((b) => b[3]))).toBe(height);
  expect(() => pack([{ w: 300, h: 300 }], 256, 4)).toThrow(/lleno/);
});

it('rectifica un trapecio, interpolando en la intersección de las diagonales', () => {
  const data = Buffer.alloc(11 * 11 * 3);
  for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
    data[(11*y+x)*3] = 10*x;
    data[(11*y+x)*3+1] = 10*y;
  }
  const image = { data, width: 11, height: 11 };
  const out = rectify(image, [[3,1],[7,1],[9,9],[1,9]], 5, 5);
  const pixel = (i: number) => [...out.subarray(i*3, i*3+2)];
  expect(pixel(0)).toEqual([30,10]);
  expect(pixel(4)).toEqual([70,10]);
  expect(pixel(12)).toEqual([50,37]);
  expect(pixel(20)).toEqual([10,90]);
  expect(pixel(24)).toEqual([90,90]);
  expect(() => rectify(image, [[0,0],[1,0],[2,0],[0,1]], 5, 5)).toThrow();
});

it('hunde ventanas, realza bandas e ignora puntos aislados', () => {
  const rgb = Buffer.alloc(32*32*3, 190);
  rgb.fill(80, 32*3*3, 32*6*3);
  for (let y=10; y<22; y++) rgb.fill(30, (32*y+8)*3, (32*y+16)*3);
  rgb.fill(0, 25*32*3+30, 25*32*3+33);
  const { depth, normal } = relief(rgb,32,32);
  expect(depth[32*14+12]).toBeLessThan(0);
  expect(depth[32*4+10]).toBeGreaterThan(0);
  expect(depth[32*25+10]).toBe(0);
  expect(normal[(32*14+8)*3]).toBeGreaterThan(128);
  expect(normal[(32*14+15)*3]).toBeLessThan(128);
  expect(normal[(32*10+12)*3+1]).toBeLessThan(128);
});
