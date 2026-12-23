import * as THREE from 'three';
import { buildCity } from '../src/city';
import { loadCity } from '../src/loader';
import { createRenderer, Daylight } from '../src/scene';
import { groundY } from '../src/terrain';
import { audit } from './audit';

/**
 * Visor de desarrollo: construye la ciudad sin juego (ni gente ni tráfico) y dibuja un fotograma desde donde se le
 * pida. Lo usa scripts/shots.mjs para revisar los edificios; no entra en la compilación de la web.
 */
export interface Shot { x: number; z: number; dist: number; /** Rumbo desde el que se mira: 0 = desde el sur, 90 = desde el este. */ from: number; up: number; look?: number }

declare global { interface Window { shot?: (s: Shot) => void; stats?: unknown; audit?: () => ReturnType<typeof audit> } }

const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const renderer = createRenderer(canvas, true);
renderer.setSize(innerWidth, innerHeight, false);
const scene = new THREE.Scene();
const daylight = new Daylight(scene);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 4000);
const city = await loadCity(() => {});
const t0 = performance.now();
const built = buildCity(city);
scene.add(built.group);
window.stats = {
  ...built.stats, ms: Math.round(performance.now() - t0),
  meshes: built.group.children.map((o) => {
    const m = o as THREE.InstancedMesh;
    return [m.name || '?', Math.round((m.geometry.getAttribute('position').count * (m.count ?? 1)) / 3000), m.castShadow ? 'sombra' : ''].join(' ');
  }).join(', '),
};
window.audit = () => audit(city, built.group, built.walls);
window.shot = ({ x, z, dist, from, up, look = 8 }) => {
  const a = (from * Math.PI) / 180;
  const cx = x + Math.sin(a) * dist, cz = z + Math.cos(a) * dist;
  camera.position.set(cx, Math.max(groundY(cx, cz) + 1.7, groundY(x, z) + up), cz);
  const target = new THREE.Vector3(x, groundY(x, z) + look, z);
  camera.lookAt(target);
  scene.fog = new THREE.Fog('#e9d9bd', 500, 2600);
  daylight.configure(Math.max(90, dist * 1.2), camera.far);
  daylight.update(target, camera);
  renderer.render(scene, camera);
};
