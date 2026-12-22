import { expect, it } from 'vitest';
import { combineViews } from '../../../scripts/facade-views.mjs';

const image = (value: number) => ({ width: 8, height: 8, data: Buffer.alloc(8*8*3, value) });
const images = new Map([['base', image(80)], ['clean', image(160)]]);
const lines = [[0,0,7,0], [0,7,7,7]];
const base = { file: 'base', lines };

it('sustituye sólo la zona enmascarada y suaviza sus bordes interiores', () => {
  const clean = { file: 'clean', lines, span: [0.25, 0.75], band: [0.25, 0.75], feather: 2 };
  const out = combineViews(images, { floors: 1, views: [base, clean] }, 8, 8);
  const at = (x: number, y: number) => out[(y*8+x)*3];
  expect(at(0,3)).toBe(80);
  expect(at(3,0)).toBe(80);
  expect(at(2,3)).toBe(120);
  expect(at(3,3)).toBe(160);
  expect(at(4,5)).toBe(120);
  expect(at(7,7)).toBe(80);
});

it('combina dos plantas y rechaza huecos o referencias a vistas inexistentes', () => {
  const bottom = { file: 'clean', lines, start: 1 };
  const out = combineViews(images, { floors: 2, views: [base, bottom] }, 8, 8);
  expect(out[0]).toBe(80);
  expect(out.at(-1)).toBe(160);
  expect(() => combineViews(images, { floors: 2, views: [bottom] }, 8, 8)).toThrow(/sin cubrir/);
  expect(() => combineViews(new Map(), { floors: 1, views: [base] }, 8, 8)).toThrow();
});
