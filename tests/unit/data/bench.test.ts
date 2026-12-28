import { expect, it } from 'vitest';
import { angleArgs, hardwareRenderer, walkView } from '../../../scripts/bench-options.mjs';
import { SHOTS } from '../../../scripts/shots.config.mjs';

it('solo usa GL con --gpu y conserva los valores anteriores', () => {
  expect(angleArgs(true, undefined)[0]).toBe('--use-angle=gl-egl');
  expect(angleArgs(true, 'd3d11')[0]).toBe('--use-angle=d3d11');
  expect(angleArgs(false, 'd3d11')[0]).toBe('--use-angle=swiftshader');
});

it('descarta el renderizado por software o sin identificar', () => {
  for (const id of [null, 'ANGLE (SwiftShader Device)', 'Microsoft Basic Render Driver']) {
    expect(hardwareRenderer(id)).toBe(false);
  }
  expect(hardwareRenderer('ANGLE (Intel, Intel Iris Xe Graphics Direct3D11)')).toBe(true);
});

it('mira hacia la portada desde el oeste', () => {
  const shot = SHOTS['catedral-oeste'];
  const { x, z, yaw } = walkView(shot);
  expect(x).toBeLessThan(-217);
  expect(x + shot.dist * Math.sin(yaw)).toBeCloseTo(-217);
  expect(z + shot.dist * Math.cos(yaw)).toBeCloseTo(464);
});
