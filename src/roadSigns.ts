import * as THREE from 'three';
import { mergeColored } from './meshes';
import { CarriagewayIndex } from './roads';
import { surfaceY } from './terrain';
import { shared } from './textures';
import type { City } from './types';

/** Señal S-13 (paso para peatones): cuadro azul con triángulo blanco y un peatón. Dibujada aquí, sin imágenes. */
const zebraTexture = shared('paso-de-cebra', () => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1550a0'; g.fillRect(5, 5, 118, 118);
  g.fillStyle = '#f4f4f0'; g.beginPath(); g.moveTo(64, 16); g.lineTo(116, 108); g.lineTo(12, 108); g.fill();
  g.fillStyle = g.strokeStyle = '#151515'; g.lineCap = 'round';
  g.beginPath(); g.arc(65, 45, 6, 0, 7); g.fill();
  g.lineWidth = 9; g.beginPath(); g.moveTo(64, 57); g.lineTo(63, 74); g.stroke();
  g.lineWidth = 5; g.beginPath(); g.moveTo(63, 74); g.lineTo(52, 92); g.moveTo(63, 74); g.lineTo(76, 92); g.moveTo(64, 58); g.lineTo(52, 70); g.moveTo(64, 58); g.lineTo(77, 68); g.stroke();
  g.lineWidth = 4; g.beginPath(); for (let x = 28; x < 104; x += 14) { g.moveTo(x, 101); g.lineTo(x + 6, 101); } g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
});

/** Una señal por sentido en cada paso de cebra sin semáforo. */
export function zebraSigns(city: City): THREE.InstancedMesh[] {
  const at: THREE.Matrix4[] = [], road = new CarriagewayIndex(city.roads, 0.1);
  for (const c of city.crossings ?? []) {
    if (c.s) continue;
    for (const k of [-1, 1]) {
      const dx = c.u[0] * k, dz = c.u[1] * k, off = c.w / 2 + 0.6;
      const x = c.p[0] - dz * off - dx * 2.4, z = c.p[1] + dx * off - dz * 2.4;
      if (road.hits(x, z)) continue;
      at.push(new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(x, surfaceY(x, z), z));
    }
  }
  if (!at.length) return [];
  const post = mergeColored([
    [new THREE.CylinderGeometry(0.03, 0.03, 2.8, 6).translate(0, 1.4, 0.05), '#8d9296'],
    [new THREE.BoxGeometry(0.6, 0.6, 0.02).translate(0, 2.5, 0), '#8d9296'],
  ]);
  const face = new THREE.PlaneGeometry(0.6, 0.6).rotateY(Math.PI).translate(0, 2.5, -0.012);
  const make = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean) => {
    const m = new THREE.InstancedMesh(geo, mat, at.length);
    at.forEach((q, i) => m.setMatrixAt(i, q));
    m.castShadow = shadow;
    m.name = 'roadsigns';
    return m;
  };
  return [make(post, new THREE.MeshLambertMaterial({ vertexColors: true }), true), make(face, new THREE.MeshLambertMaterial({ map: zebraTexture() }), false)];
}
