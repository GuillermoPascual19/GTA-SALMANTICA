import * as THREE from 'three';
import type { BakedFace } from './textures';

// Coordenadas locales: x recorre la foto, y sube y z sale del plano hacia la calle.
export function balconyMesh(placements: Map<BakedFace, number>) {
  const parts: { transform: THREE.Matrix4; color: string }[] = [];
  for (const [face, base] of placements) {
    const spec = face.balconies;
    if (!spec || !Number.isInteger(spec.floors) || spec.floors < 1 || spec.floors > 40 || !Array.isArray(spec.spans)) continue;
    const dx = face.b[0] - face.a[0], dz = face.b[1] - face.a[1];
    const length = Math.hypot(dx, dz);
    if (length < 1 || length > 120) continue;
    const basis = new THREE.Matrix4().makeRotationY(-Math.atan2(dz, dx));
    basis.setPosition(face.a[0], base, face.a[1]);
    function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
      const transform = new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z);
      parts.push({ transform: transform.premultiply(basis), color });
    }
    for (const span of spec.spans) {
      if (!Array.isArray(span) || span.length !== 3 || !span.every(Number.isFinite)) continue;
      const [a, b, depth] = span;
      const width = (b-a)*length;
      if (a < 0 || b > 1 || width < 0.6 || depth < 0.3 || depth > 2.5) continue;
      const x = (a+b)*length/2;
      const n = Math.ceil(width / 1.25);
      const rail = spec.rail ?? '#534d44';
      for (let i = 0; i < spec.floors; i++) {
        const y = face.height * i / spec.floors;
        box(x, y-0.09, depth/2-0.03, width, 0.18, depth+0.06, '#cabba3');
        const front = depth-0.05;
        if (spec.panel) box(x, y+0.49, front-0.04, width-0.06, 0.86, 0.032, spec.panel);
        for (let k = 0; k <= n; k++) {
          box(x + (k/n-0.5)*(width-0.08), y+0.52, front, 0.048, 1.04, 0.048, rail);
        }
        for (const h of spec.panel ? [0.09, 0.92, 1.04] : [0.16, 0.48, 0.81, 1.04]) {
          const thickness = h === 1.04 ? 0.055 : 0.026;
          box(x, y+h, front, width, thickness, 0.045, rail);
          for (const side of [-1, 1]) {
            if (side < 0 ? a === 0 : b === 1) continue;
            box(x+side*(width/2-0.04), y+h, front/2, 0.045, thickness, front, rail);
          }
        }
      }
    }
  }
  if (!parts.length) return;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), parts.length);
  parts.forEach(({ transform, color }, i) => {
    mesh.setMatrixAt(i, transform);
    mesh.setColorAt(i, new THREE.Color(color));
  });
  mesh.name = 'balconies';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
