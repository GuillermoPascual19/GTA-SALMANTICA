import { expect, it } from 'vitest';
import { cameraRay, unwrap, visibleWalls } from '../../../scripts/project-facades.mjs';

const cam = { x: 0, z: 0, eye: 2, heading: 0, base: 0, range: 40, minWidth: 3, model: 'equirectangular' };
const front = { r: [-4,-12, 4,-12, 4,-10, -4,-10], h: 4, g: 1 };

it('proyecta el norte, el este y el cénit de una esfera nivelada', () => {
  expect(cameraRay(cam, 0, 2, -10)).toEqual([0.5, 0.5]);
  expect(cameraRay(cam, 10, 2, 0)).toEqual([0.75, 0.5]);
  expect(cameraRay(cam, 0, 10, 0)?.[1]).toBe(0);
  expect(cameraRay({ ...cam, heading: 90 }, 10, 2, 0)?.[0]).toBeCloseTo(0.5);
});

it('escoge el tramo frontal en orden de lectura y descarta el oculto aunque esté seleccionado', () => {
  const [wall] = visibleWalls([front], cam);
  expect(wall.a).toEqual([-4,-10]);
  expect(wall.b).toEqual([4,-10]);
  const near = { r: [-3,-6, 3,-6, 3,-4, -3,-4], h: 5, g: 2 };
  expect(visibleWalls([front, near], { ...cam, groups: [1] })).toHaveLength(0);
});

it('rectifica una fachada que cruza la costura del 360 sin mezclar el centro de la foto', () => {
  const image = { info: { width: 32, height: 16 }, data: Buffer.alloc(32*16*3) };
  for (let y=0; y<16; y++) for (let x=0; x<32; x++) {
    const p = 3*(32*y+x);
    image.data[p] = x < 5 || x >= 27 ? 200 : 0;
    image.data[p+1] = y*10;
  }
  const [wall] = visibleWalls([front], cam);
  const out = unwrap(image, { ...cam, heading: 180 }, wall, 9, 5)!;
  for (let i=0; i<out.length; i+=3) expect(out[i]).toBe(200);
  expect(out[1]).toBeLessThan(out[out.length-2]);
  expect(unwrap(image, { ...cam, model: 'pinhole', heading: 180 }, wall, 9, 5)).toBeNull();
});
