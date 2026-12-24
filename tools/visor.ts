import * as THREE from 'three';
import { buildCity } from '../src/city';
import { loadCity } from '../src/loader';
import { createRenderer, Daylight } from '../src/scene';
import { Signals } from '../src/signals';
import { Crowd, Traffic } from '../src/agents';
import { buildNetworks } from '../src/network';
import { ParkedCars } from '../src/parked';
import { Player } from '../src/player';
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
// ?cerca=x,z,r construye solo lo que hay a menos de r m: con poca memoria no cabe la ciudad entera en el visor
const [px, pz, pr] = (new URLSearchParams(location.search).get('cerca') ?? '').split(',').map(Number);
if (pr > 0) {
  const near = (p: readonly number[]) => p.some((v, i) => i % 2 === 0 && Math.hypot(v - px, p[i + 1] - pz) < pr);
  city.roads = city.roads.filter((r) => near(r.p));
  city.buildings = city.buildings.filter((b) => near(b.r));
  city.green = city.green.filter((g) => near(g.r));
  city.plazas = city.plazas.filter((g) => near(g.r));
  city.trees = (city.trees ?? []).filter((_, i, t) => near(t.slice(i - (i % 2), i - (i % 2) + 2)));
  for (const k of ['signals', 'crossings', 'yields', 'props'] as const) (city[k] as { p: number[] }[] | undefined) = city[k]?.filter((q) => near(q.p));
}
const t0 = performance.now();
const built = buildCity(city);
const signals = new Signals(city);
scene.add(built.group, signals.group);
// ?vida añade tráfico, aparcados, gente y una persona de 1,76 m en el punto al que se mira, para juzgar la escala
let live: ((x: number, z: number) => void) | null = null;
if (new URLSearchParams(location.search).has('vida')) {
  const { drive, walk } = buildNetworks(city), traffic = new Traffic(drive, 60), crowd = new Crowd(walk, 160), parked = new ParkedCars(city), player = new Player();
  traffic.light = (s) => signals.state(s);
  scene.add(traffic.group, crowd.group, parked.group, player.root);
  live = (x, z) => {
    const p = new THREE.Vector3(x, 0, z);
    for (let i = 0; i < 900; i++) { signals.update(1 / 30); traffic.update(1 / 30); crowd.update(1 / 30, p, null, { x, z, r: 200 }); }
    parked.update(x, z);
    player.place(x, z);
  };
}
window.stats = {
  ...built.stats, ms: Math.round(performance.now() - t0),
  meshes: built.group.children.map((o) => {
    const m = o as THREE.InstancedMesh;
    return [m.name || '?', Math.round((m.geometry.getAttribute('position').count * (m.count ?? 1)) / 3000), m.castShadow ? 'sombra' : ''].join(' ');
  }).join(', '),
};
window.audit = () => audit(city, built.group, built.walls);
window.shot = ({ x, z, dist, from, up, look = 8 }) => {
  live?.(x, z);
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
