import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import '@fontsource/big-shoulders-display/800';
import '@fontsource/big-shoulders-display/500';
import './style.css';
import { buildCity } from './city';
import { StreetIndex } from './labels';
import type { City } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function loadCity(onProgress: (f: number) => void): Promise<City> {
  const res = await fetch(new URL('city/city.json', document.baseURI));
  if (!res.ok) throw new Error(`No se encontró city/city.json (${res.status}). Ejecuta "npm run data".`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.json();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}

function setProgress(f: number, label?: string) {
  $('load-bar').style.transform = `scaleX(${f})`;
  $('load-pct').textContent = `${Math.round(f * 100)} %`;
  if (label) $('load-label').textContent = label;
}

/** Busca un lugar por nombre en los datos; si no aparece, usa la posición aproximada. */
function findPlace(city: City, re: RegExp, fallback: [number, number]): [number, number] {
  const hit =
    city.landmarks.find((l) => re.test(l.n))?.p ??
    city.plazas.filter((p) => p.n && re.test(p.n)).map((p) => centroid(p.r))[0] ??
    city.green.filter((g) => g.n && re.test(g.n)).map((g) => centroid(g.r))[0] ??
    city.buildings.filter((b) => b.n && re.test(b.n)).map((b) => centroid(b.r))[0] ??
    city.roads.filter((r) => r.n && re.test(r.n)).map((r) => centroid(r.p))[0];
  return hit ?? fallback;
}
function centroid(r: number[]): [number, number] {
  let x = 0, z = 0;
  for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; }
  return [x / (r.length / 2), z / (r.length / 2)];
}

async function main() {
  const canvas = $<HTMLCanvasElement>('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const sky = new THREE.Color('#9fc3dc');
  scene.background = sky;
  scene.fog = new THREE.Fog('#c9d6d8', 500, 2200);

  const camera = new THREE.PerspectiveCamera(55, 1, 1, 6000);
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 25;
  controls.maxDistance = 1800;
  controls.screenSpacePanning = false;

  scene.add(new THREE.HemisphereLight('#e4eef5', '#9c8466', 1.6));
  const sun = new THREE.DirectionalLight('#fff1d6', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -450;
  sc.right = sc.top = 450;
  sc.near = 10;
  sc.far = 1600;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const sunDir = new THREE.Vector3(-0.55, 0.62, 0.55).normalize(); // sol de tarde desde el suroeste

  setProgress(0, 'Descargando las calles');
  const city = await loadCity((f) => setProgress(f * 0.8));
  setProgress(0.85, 'Levantando la ciudad');
  await new Promise((r) => setTimeout(r, 30));
  const { group, stats } = buildCity(city);
  scene.add(group);
  console.info('[salmantica]', stats, 'OSM:', city.meta.osmTimestamp);

  const labels = new StreetIndex(city, $('labels'));

  const spots: Record<string, [number, number]> = {
    plaza: findPlace(city, /^plaza mayor$/i, [0, 0]),
    catedral: findPlace(city, /catedral nueva|catedral de salamanca|catedral/i, [-130, 485]),
    huerto: findPlace(city, /calixto/i, [-230, 520]),
    puente: findPlace(city, /puente romano/i, [-300, 880]),
  };

  const flyTo = (key: string, distance = 260) => {
    const [x, z] = spots[key];
    flight = {
      from: controls.target.clone(),
      to: new THREE.Vector3(x, 0, z),
      camFrom: camera.position.clone(),
      camTo: new THREE.Vector3(x + distance * 0.55, distance * 0.75, z + distance * 0.75),
      t: 0,
    };
  };
  let flight: { from: THREE.Vector3; to: THREE.Vector3; camFrom: THREE.Vector3; camTo: THREE.Vector3; t: number } | null = null;

  // vista inicial: la Plaza Mayor desde el sur, con las Catedrales detrás de la cámara a la izquierda
  const [px, pz] = spots.plaza;
  controls.target.set(px, 0, pz);
  camera.position.set(px + 160, 190, pz + 260);
  controls.update();

  document.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) =>
    b.addEventListener('click', () => flyTo(b.dataset.go!)));
  addEventListener('keydown', (e) => {
    const key = { Digit1: 'plaza', Digit2: 'catedral', Digit3: 'huerto', Digit4: 'puente' }[e.code];
    if (key) flyTo(key);
  });

  const resize = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  setProgress(1, 'Listo');
  $('loader').classList.add('done');
  $('hud').hidden = false;
  setTimeout(() => $('loader').remove(), 900);

  // reloj de juego: 1 minuto de juego por segundo real, empezando a las 18:30
  let gameMinutes = 18 * 60 + 30;
  let lastStreet = '';
  const timer = new THREE.Timer();
  timer.connect(document);
  let hudTimer = 0;

  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(0.1, timer.getDelta());
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 1.6);
      const k = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (-2 * flight.t + 2) ** 3 / 2;
      controls.target.lerpVectors(flight.from, flight.to, k);
      camera.position.lerpVectors(flight.camFrom, flight.camTo, k);
      if (flight.t >= 1) flight = null;
    }
    controls.update();

    // la sombra sigue al punto de mira
    const t = controls.target;
    sun.target.position.copy(t);
    sun.position.copy(t).addScaledVector(sunDir, 800);

    labels.update(camera, t, innerWidth, innerHeight);

    hudTimer += dt;
    gameMinutes += dt;
    if (hudTimer > 0.2) {
      hudTimer = 0;
      const street = labels.nearestStreet(t.x, t.z) ?? 'Fuera de la calzada';
      if (street !== lastStreet) {
        lastStreet = street;
        $('street').textContent = street;
        $('zone').textContent = labels.nearestZone(t.x, t.z);
      }
      const m = Math.floor(gameMinutes) % (24 * 60);
      $('clock').textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    }
    renderer.render(scene, camera);
  });
}

main().catch((e) => {
  console.error(e);
  $('load-label').textContent = String(e.message ?? e);
  $('loader').classList.add('error');
});
