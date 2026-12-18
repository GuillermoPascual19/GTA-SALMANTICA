import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import '@fontsource/big-shoulders-display/800';
import '@fontsource/big-shoulders-display/500';
import './style.css';
import { buildCity, centroidOf } from './city';
import { StreetIndex } from './labels';
import { buildNetworks } from './network';
import { Traffic, Crowd } from './agents';
import { Collider, Player } from './player';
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
const frame = () => new Promise((r) => setTimeout(r, 16));

/** Busca un lugar por nombre en los datos; si no aparece, usa la posición aproximada. */
function findPlace(city: City, re: RegExp, fallback: [number, number]): [number, number] {
  return (
    city.landmarks.find((l) => re.test(l.n))?.p ??
    city.plazas.filter((p) => p.n && re.test(p.n)).map((p) => centroidOf(p.r))[0] ??
    city.green.filter((g) => g.n && re.test(g.n)).map((g) => centroidOf(g.r))[0] ??
    city.buildings.filter((b) => b.n && re.test(b.n)).map((b) => centroidOf(b.r))[0] ??
    city.roads.filter((r) => r.n && re.test(r.n)).map((r) => centroidOf(r.p))[0] ??
    fallback
  );
}

/** Cúpula de cielo con degradado y halo del sol. */
function makeSky(sunDir: THREE.Vector3) {
  const geo = new THREE.SphereGeometry(4000, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sunDir: { value: sunDir } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 sunDir; varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, -0.1, 1.0);
        vec3 horizon = vec3(0.96, 0.82, 0.62);
        vec3 zenith = vec3(0.32, 0.55, 0.82);
        vec3 col = mix(horizon, zenith, pow(max(h, 0.0), 0.55));
        float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        col += vec3(1.0, 0.8, 0.5) * pow(s, 64.0) * 0.9 + vec3(1.0, 0.7, 0.4) * pow(s, 6.0) * 0.18;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -1;
  return m;
}

async function main() {
  const canvas = $<HTMLCanvasElement>('game');
  // Calidad adaptativa: móviles y equipos modestos renderizan a menos resolución y con menos gente.
  const lowEnd = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowEnd, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, lowEnd ? 1.25 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const sunDir = new THREE.Vector3(-0.55, 0.55, 0.62).normalize(); // sol de tarde desde el suroeste
  const sky = makeSky(sunDir);
  scene.add(sky);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 25;
  controls.maxDistance = 1800;
  controls.screenSpacePanning = false;
  controls.enabled = false;

  scene.add(new THREE.HemisphereLight('#e4eef5', '#9c8466', 1.5));
  const sun = new THREE.DirectionalLight('#fff0d2', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(lowEnd ? 2048 : 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.5;
  scene.add(sun, sun.target);
  const setShadowSize = (s: number) => {
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -s;
    sc.right = sc.top = s;
    sc.near = 10;
    sc.far = 1600;
    sc.updateProjectionMatrix();
  };

  setProgress(0, 'Descargando las calles');
  const city = await loadCity((f) => setProgress(f * 0.6));
  setProgress(0.65, 'Levantando la ciudad');
  await frame();
  const built = buildCity(city);
  scene.add(built.group);
  setProgress(0.85, 'Sacando a la gente a la calle');
  await frame();
  const { drive, walk } = buildNetworks(city);
  const driveLen = drive.out.flat().reduce((s, e) => s + e.len, 0);
  const walkLen = walk.out.flat().reduce((s, e) => s + e.len, 0);
  const density = lowEnd ? 0.5 : 1;
  const traffic = new Traffic(drive, Math.round(Math.min(180, driveLen / 2 / 70) * density));
  const crowd = new Crowd(walk, Math.round(Math.min(450, walkLen / 2 / 28) * density));
  scene.add(traffic.mesh, crowd.group);
  const collider = new Collider(built.walls);
  console.info('[salmantica]', JSON.stringify({ ...built.stats, coches: traffic.count, peatones: crowd.count, osm: city.meta.osmTimestamp }));

  const labels = new StreetIndex(city, $('labels'));
  const spots: Record<string, [number, number]> = {
    plaza: findPlace(city, /^plaza mayor$/i, [0, 0]),
    catedral: findPlace(city, /catedral nueva|catedral de salamanca|catedral/i, [-130, 485]),
    huerto: findPlace(city, /calixto/i, [-230, 520]),
    puente: findPlace(city, /puente romano/i, [-300, 880]),
  };

  // ---- jugador a pie ----
  const player = new Player();
  scene.add(player.root);
  const spawn = (key: string) => {
    const [x, z] = spots[key];
    player.pos.set(x, 0, z);
    collider.resolve(player.pos, 0.6);
  };
  spawn('plaza');

  let mode: 'walk' | 'aerial' = 'walk';
  let camYaw = Math.PI * 0.15, camPitch = 0.32, camDist = 6.5;
  const keys = new Set<string>();

  // ---- vista aérea ----
  let flight: { from: THREE.Vector3; to: THREE.Vector3; camFrom: THREE.Vector3; camTo: THREE.Vector3; t: number } | null = null;
  const flyTo = (key: string, distance = 260) => {
    const [x, z] = spots[key];
    flight = {
      from: controls.target.clone(), to: new THREE.Vector3(x, 0, z), camFrom: camera.position.clone(),
      camTo: new THREE.Vector3(x + distance * 0.55, distance * 0.75, z + distance * 0.75), t: 0,
    };
  };
  const applyMode = () => {
    controls.enabled = mode === 'aerial';
    document.body.dataset.mode = mode;
    $('mode-btn').textContent = mode === 'walk' ? 'V  Vista aérea' : 'V  Ir a pie';
    setShadowSize(mode === 'walk' ? 120 : 450);
    scene.fog = mode === 'walk' ? new THREE.Fog('#e9d9bd', 220, 1100) : new THREE.Fog('#e9d9bd', 500, 2400);
    camera.near = mode === 'walk' ? 0.3 : 1;
    camera.updateProjectionMatrix();
  };
  const toggleMode = () => {
    if (mode === 'walk') {
      mode = 'aerial';
      controls.target.copy(player.pos);
      camera.position.set(player.pos.x + 140, 170, player.pos.z + 220);
    } else {
      mode = 'walk';
      // aterriza donde mira la vista aérea
      player.pos.set(controls.target.x, 0, controls.target.z);
      collider.resolve(player.pos, 0.6);
    }
    flight = null;
    applyMode();
  };
  const goTo = (key: string) => (mode === 'walk' ? spawn(key) : flyTo(key));

  addEventListener('keydown', (e) => {
    keys.add(e.code);
    const go = ({ Digit1: 'plaza', Digit2: 'catedral', Digit3: 'huerto', Digit4: 'puente' } as Record<string, string>)[e.code];
    if (go) goTo(go);
    if (e.code === 'KeyV') toggleMode();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  $('mode-btn').addEventListener('click', toggleMode);
  document.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => goTo(b.dataset.go!)));

  // ratón: arrastrar para girar la cámara, rueda para acercar
  let dragging = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (mode === 'walk' && e.pointerType === 'mouse') { dragging = true; canvas.setPointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (dragging) { dragging = false; canvas.releasePointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging || mode !== 'walk') return;
    camYaw -= e.movementX * 0.005;
    camPitch = Math.min(1.2, Math.max(0.05, camPitch + e.movementY * 0.004));
  });
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'walk') return;
    camDist = Math.min(30, Math.max(3, camDist * (1 + Math.sign(e.deltaY) * 0.1)));
  }, { passive: true });

  // táctil: mitad izquierda mueve, mitad derecha gira la cámara
  const touch = { x: 0, z: 0, id: -1, ox: 0, oy: 0, look: -1, lx: 0, ly: 0 };
  canvas.addEventListener('touchstart', (e) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < innerWidth / 2 && touch.id < 0) { touch.id = t.identifier; touch.ox = t.clientX; touch.oy = t.clientY; }
      else if (touch.look < 0) { touch.look = t.identifier; touch.lx = t.clientX; touch.ly = t.clientY; }
    }
  }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (mode !== 'walk') return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === touch.id) {
        touch.x = Math.max(-1, Math.min(1, (t.clientX - touch.ox) / 50));
        touch.z = Math.max(-1, Math.min(1, (t.clientY - touch.oy) / 50));
      } else if (t.identifier === touch.look) {
        camYaw -= (t.clientX - touch.lx) * 0.006;
        camPitch = Math.min(1.2, Math.max(0.05, camPitch + (t.clientY - touch.ly) * 0.004));
        touch.lx = t.clientX; touch.ly = t.clientY;
      }
    }
  }, { passive: true });
  canvas.addEventListener('touchend', (e) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === touch.id) { touch.id = -1; touch.x = touch.z = 0; }
      if (t.identifier === touch.look) touch.look = -1;
    }
  }, { passive: true });

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  applyMode();

  setProgress(1, 'Listo');
  $('loader').classList.add('done');
  $('hud').hidden = false;
  setTimeout(() => $('loader').remove(), 900);

  let gameMinutes = 18 * 60 + 30; // 1 minuto de juego por segundo real
  let lastStreet = '';
  const timer = new THREE.Timer();
  timer.connect(document);
  let hudTimer = 0;
  const focus = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  const camWant = new THREE.Vector3();
  const camFree = new THREE.Vector3();

  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(0.05, timer.getDelta());

    if (mode === 'walk') {
      const input = {
        x: (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touch.x,
        z: (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) + touch.z,
        run: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      };
      player.update(dt, input, camYaw, collider);
      // cámara en tercera persona que no atraviesa paredes
      camTarget.set(player.pos.x, 1.6, player.pos.z);
      camWant.set(
        player.pos.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
        1.6 + Math.sin(camPitch) * camDist,
        player.pos.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist,
      );
      camFree.copy(camWant);
      collider.resolve(camWant, 0.4);
      if (camFree.distanceToSquared(camWant) > 0.01) camWant.y = Math.max(camWant.y, 1.8);
      camera.position.lerp(camWant, Math.min(1, dt * 12));
      camera.lookAt(camTarget);
      focus.copy(player.pos);
    } else {
      if (flight) {
        flight.t = Math.min(1, flight.t + dt / 1.6);
        const k = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (-2 * flight.t + 2) ** 3 / 2;
        controls.target.lerpVectors(flight.from, flight.to, k);
        camera.position.lerpVectors(flight.camFrom, flight.camTo, k);
        if (flight.t >= 1) flight = null;
      }
      controls.update();
      focus.copy(controls.target);
    }

    traffic.update(dt, player.pos);
    crowd.update(dt, player.pos);

    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(sunDir, 800);
    sky.position.copy(camera.position);

    labels.update(camera, mode === 'walk' ? camTarget : focus, innerWidth, innerHeight);

    hudTimer += dt;
    gameMinutes += dt;
    if (hudTimer > 0.2) {
      hudTimer = 0;
      const street = labels.nearestStreet(focus.x, focus.z) ?? 'Fuera de la calzada';
      if (street !== lastStreet) {
        lastStreet = street;
        $('street').textContent = street;
        $('zone').textContent = labels.nearestZone(focus.x, focus.z);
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
