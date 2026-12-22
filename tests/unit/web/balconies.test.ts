import { expect, it } from 'vitest';
import { balconyMesh } from '../../../src/balconies';
import type { BakedFace } from '../../../src/textures';

const face: BakedFace = {
  a: [5,0], b: [5,10], base: 3.6, height: 9, name: 'test', source: 'test',
  license: 'CC0', uv: [0,0,1,1], balconies: { floors: 3, spans: [[0.1,0.9,1.2]] },
};

it('agrupa los vuelos en una malla y los orienta hacia la calle', () => {
  const mesh = balconyMesh(new Map([[face, 4]]))!;
  mesh.computeBoundingBox();
  const box = mesh.boundingBox!;
  expect(box.min.x).toBeCloseTo(3.8);
  expect(box.min.z).toBeCloseTo(1);
  expect(box.max.z).toBeCloseTo(9);
  expect(box.min.y).toBeCloseTo(3.82);
  expect(box.max.y).toBeCloseTo(11.0675);
  expect(mesh.castShadow).toBe(true);
});

it('sin tramos válidos no añade llamadas de dibujo', () => {
  expect(balconyMesh(new Map())).toBeUndefined();
  expect(balconyMesh(new Map([[{ ...face, balconies: { floors: 3, spans: [[0,1,10]] } }, 0]]))).toBeUndefined();
});
