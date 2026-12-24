import * as THREE from 'three';
import { CAR_MODELS, CARS, carGeometry, carMaterial, farCarGeometry } from '../src/models';
import { Graph } from '../src/network';
import { Crowd } from '../src/people';
import { rigHuman } from '../src/human';
import { createRenderer, Daylight } from '../src/scene';

/** Escaparate de desarrollo: los vehículos y las personas en fila, para revisarlos sin cargar la ciudad. */
declare global { interface Window { view?: (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov?: number) => void } }

const renderer = createRenderer(document.querySelector<HTMLCanvasElement>('#c')!, true);
renderer.setSize(innerWidth, innerHeight, false);
const scene = new THREE.Scene(), daylight = new Daylight(scene);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#8a8780' }));
floor.receiveShadow = true;
scene.add(floor);
const mat = carMaterial();
let x = -14;
CAR_MODELS.forEach((m, i) => {
  x += CARS[m].W / 2 + 0.9;
  for (const [far, z] of [[false, 0], [true, -16]] as const) {
    const mesh = new THREE.InstancedMesh(far ? farCarGeometry(m) : carGeometry(m), mat, 1);
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.setColorAt(0, new THREE.Color(CARS[m].colors[(i * 5 + 3) % CARS[m].colors.length]));
    mesh.position.set(x, 0, z);
    mesh.castShadow = true;
    scene.add(mesh);
  }
  console.log(m, x.toFixed(1), carGeometry(m).getAttribute('position').count / 3);
  x += CARS[m].W / 2;
});
const t0 = performance.now();
const me = rigHuman({ build: 'ancho', top: 'cazadora', bottom: 'pantalon', hair: 'corto', backpack: true }, { skin: '#dda985', hair: '#2b1d14', top: '#7a2b22', bottom: '#2c3f5e', shoes: '#2b2b2d', accent: '#2f4a3a' });
console.log('persona', Math.round(performance.now() - t0), 'ms', me.mesh.geometry.index!.count / 3);
me.mesh.position.set(0, 0, 6);
scene.add(me.mesh);
const walk = rigHuman({ build: 'fino', top: 'abrigo', bottom: 'falda', hair: 'largo', scarf: true }, { skin: '#e8bf98', hair: '#5a3a24', top: '#b08a5a', skirt: '#3b4a6b', legs: '#2e2a2b', shoes: '#3a2a20', accent: '#b23a2f' });
walk.mesh.position.set(1, 0, 6);
walk.bones.thighL.rotation.x = -0.5; walk.bones.shinL.rotation.x = 0.35; walk.bones.thighR.rotation.x = 0.35; walk.bones.shinR.rotation.x = 0.5; walk.bones.armL.rotation.x = 0.5; walk.bones.armR.rotation.x = -0.5; walk.bones.foreR.rotation.x = -0.6;
scene.add(walk.mesh);
// peatones: la misma red de una calle recta, cerca y lejos
const street = new Graph();
street.addRoad({ k: 'pedestrian', w: 8, p: [-9, 12, 9, 12] } as never, false);
const crowd = new Crowd(street, 40);
scene.add(crowd.group);
for (let i = 0; i < 60; i++) crowd.update(0.05, new THREE.Vector3(500, 0, 0), null, { x: 0, z: 12, r: 300 });
crowd.group.children.forEach((m) => console.log(m.name, ((m as THREE.InstancedMesh).geometry.index!.count / 3)));
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 500);
daylight.configure(25, 500);
window.view = (cx, cy, cz, tx, ty, tz, fov = 40) => {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(cx, cy, cz);
  camera.lookAt(tx, ty, tz);
  daylight.update(new THREE.Vector3(tx, 0, tz), camera);
  renderer.render(scene, camera);
};
