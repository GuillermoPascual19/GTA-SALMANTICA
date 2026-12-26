export function angleArgs(gpu, gl) {
  return [
    ...(gpu ? ['--use-angle=' + (gl || 'gl-egl')] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    '--ignore-gpu-blocklist',
  ];
}

// Mismo rumbo y distancia que en el visor. El jugador mira al punto de interés.
export function walkView({ x, z, from, dist }) {
  const angle = from * Math.PI / 180;
  return { x: x + dist * Math.sin(angle), z: z + dist * Math.cos(angle), yaw: angle + Math.PI };
}

export function hardwareRenderer(renderer) {
  return Boolean(renderer) && !/swiftshader|microsoft basic render|llvmpipe|software rasterizer/i.test(renderer);
}
