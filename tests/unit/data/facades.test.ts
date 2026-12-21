import { expect, it } from 'vitest';
import { rectify, relief } from '../../../scripts/facade-image.mjs';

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
