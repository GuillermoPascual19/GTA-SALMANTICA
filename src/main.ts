import { facadeCredits, facadePages, loadFacades } from './textures';
import { parkingVent } from './portugal';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import '@fontsource/big-shoulders-display/800';
import '@fontsource/big-shoulders-display/500';
import './style.css';
import { buildCity, centroidOf, smoothRoads } from './city';
import { tileGroup } from './chunks';
import { AdaptiveResolution, FpsMeter } from './quality';
import { StreetIndex } from './labels';
import { buildNetworks } from './network';
import { Traffic, Crowd } from './agents';
import { Player } from './player';
import { Collider } from './physics';
import { PlayerCar } from './vehicle';
import { SpawnFinder } from './spawn';
import { StreetView, type DropKind } from './streetview';
import { Missions } from './missionHud';
import { CONFIG, type PlaceKey } from './config';
import type { CatastroFile, City } from './types';
import { bridgeRails, groundY, setTerrain, smoothUnderRoads, type TerrainFile } from './terrain';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Descarga un JSON del propio sitio informando del progreso. Devuelve null si no existe. */
async function fetchJson<T>(path: string, onProgress: (f: number) => void): Promise<T | null> {
  const res = await fetch(new URL(path, document.baseURI));
  // Un servidor con fallback de SPA (vite preview, vite dev) responde 200 con index.html
  // a un fichero que no existe: eso también cuenta como "no existe".
  if (res.status === 404 || res.headers.get('content-type')?.includes('text/html')) return null;
  if (!res.ok) throw new Error(`No se pudo cargar ${path} (${res.status}).`);
  // algunos servidores devuelven index.html en lugar de un 404: eso cuenta como «no existe»
  if (!(res.headers.get('content-type') ?? '').includes('json')) return null;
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

/** Calles y demás de OSM, más los edificios del Catastro si se generaron. */
async function loadCity(onProgress: (f: number) => void): Promise<City> {
  const city = await fetchJson<City>('city/city.json', (f) => onProgress(f * 0.5));
  if (!city) throw new Error('No se encontró city/city.json. Ejecuta "npm run data".');
  const cat = await fetchJson<CatastroFile>('city/catastro.json', (f) => onProgress(0.5 + f * 0.5));
  const terrain = await fetchJson<TerrainFile>('city/terrain.json', () => {});
  if (terrain) {
    setTerrain(terrain);
    // rasantes suaves bajo las calles (antes de construir nada que pise el suelo)
    smoothUnderRoads(smoothRoads(city.roads));
    city.meta.terrain = terrain.meta.attribution;
  }
  if (cat) {
    for (const b of cat.buildings) {
      const vent = parkingVent(b);
      if (vent) (city.vents ??= []).push(vent);
      else city.buildings.push({ ...b, holes: b.holes ?? [], m: b.m ?? 0, c: b.c ?? null });
    }
    city.meta.catastro = cat.meta;
  }
  return city;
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

const TILE = Number(new URLSearchParams(location.search).get('tile')) || 320;

async function main() {
  const canvas = $<HTMLCanvasElement>('game');
  // Calidad adaptativa: móviles y equipos modestos renderizan a menos resolución y con menos gente.
  const lowEnd = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowEnd, powerPreference: 'high-performance' });
  // Resolución adaptativa: parte de como mucho 1,5 (2 en pantallas retina cuesta el doble de
  // píxeles y apenas se nota en movimiento) y baja sola si el equipo no llega a ~50 FPS.
  // ?res=0.5…1 fija la escala (para comparar equipos o si se prefiere nitidez a fluidez)
  const fixedRes = Number(new URLSearchParams(location.search).get('res')) || null;
  const resolution = new AdaptiveResolution(renderer, Math.min(devicePixelRatio, lowEnd ? 1.25 : 1.5), fixedRes);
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
  // 2048 da ~12 cm por texel en la caja de ±120 m a pie; 4096 cuadruplicaba el coste de la sombra
  sun.shadow.mapSize.setScalar(2048);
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
  if (city.meta.terrain) $('credits-terrain').textContent = ` · ${city.meta.terrain}`;
  if (city.meta.catastro) {
    // textContent: nunca se interpreta como HTML
    $('credits-catastro').textContent =
      ` · ${city.meta.catastro.attribution} (consulta: ${city.meta.catastro.accessed})`;
  }
  setProgress(0.65, 'Levantando la ciudad');
  await frame();
  // Fachadas fotográficas opcionales: si faltan o fallan, la ciudad sale con las procedurales.
  // El índice de láminas lo escribe `npm run data:facades`; sin él, solo la lámina principal.
  const pageList = facadePages(await fetchJson<unknown>('facades/pages.json', () => {}).catch(() => undefined));
  const pages = await Promise.all(pageList.map(path =>
    fetchJson<unknown>(path + 'manifest.json', () => {})
      .then(entries => loadFacades(entries, path))
      .catch(error => { console.warn('Fachadas fotográficas no disponibles', path, error); return undefined; })));
  const atlases = pages.filter(page => page !== undefined);
  if (atlases.length) {
    // Créditos cortos (autor y licencia); la fuente completa de cada foto, al pasar el ratón.
    const credits = facadeCredits(atlases.flatMap(page => page.faces));
    const el = $('credits-facades');
    el.textContent = ` · Fachadas: ${credits.short}`;
    el.title = credits.full;
  }
  const built = buildCity(city, atlases);
  // baldosas de TILE m: la cámara y la caja de sombras solo dibujan lo que tienen delante
  tileGroup(built.group, TILE);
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
  // fachadas (altura infinita) y pretiles de los puentes (solo a su altura: se puede pasar por debajo)
  const collider = new Collider([...built.walls, ...bridgeRails()]);
  const finder = new SpawnFinder(city, walk, drive);
  if (CONFIG.debug) console.info('[salmantica]', JSON.stringify({ ...built.stats, coches: traffic.count, peatones: crowd.count, osm: city.meta.osmTimestamp }));

  const labels = new StreetIndex(city, $('labels'));
  const spots: Record<PlaceKey, [number, number]> = {
    plaza: findPlace(city, /^plaza mayor$/i, [0, 0]),
    catedral: findPlace(city, /catedral nueva|catedral de salamanca|catedral/i, [-130, 485]),
    huerto: findPlace(city, /calixto/i, [-230, 520]),
    puente: findPlace(city, /puente romano/i, [-300, 880]),
  };

  // ---- jugador a pie y su coche ----
  const player = new Player(CONFIG.walkSpeed, CONFIG.runSpeed);
  const car = new PlayerCar(CONFIG.carMaxKmh / 3.6);
  scene.add(player.root, car.mesh);

  type Mode = 'walk' | 'drive' | 'aerial';
  let mode: Mode = 'walk';
  let camYaw = Math.PI * 0.15, camPitch = 0.32, camDist = 6.5;
  let descend = 0; // > 0 mientras la cámara baja de la vista aérea a la calle
  const keys = new Set<string>();

  const toast = (msg: string) => {
    const el = $('toast');
    el.textContent = msg; // textContent: nunca se interpreta como HTML
    el.classList.remove('show');
    void el.offsetWidth; // reinicia la animación
    el.classList.add('show');
  };

  /** Pone al personaje a pie en (x, z), o en la calle más cercana si el punto es un edificio. */
  const placeWalker = (x: number, z: number) => {
    const p = finder.forWalk(x, z);
    if (!p) return false;
    player.place(p.x, p.z);
    collider.resolve(player.pos, 0.6);
    player.root.position.copy(player.pos);
    return true;
  };
  /** Pone el coche del jugador en la calzada más cercana a (x, z). */
  const placeCar = (x: number, z: number, maxR = 250, color?: string) => {
    const p = finder.forDrive(x, z, maxR);
    if (!p) return false;
    car.place(p.x, p.z, p.yaw, color);
    return true;
  };

  // ---- vista aérea ----
  let flight: { from: THREE.Vector3; to: THREE.Vector3; camFrom: THREE.Vector3; camTo: THREE.Vector3; t: number } | null = null;
  const flyTo = (key: PlaceKey, distance = 260) => {
    const [x, z] = spots[key];
    flight = {
      from: controls.target.clone(), to: new THREE.Vector3(x, groundY(x, z), z), camFrom: camera.position.clone(),
      camTo: new THREE.Vector3(x + distance * 0.55, groundY(x, z) + distance * 0.75, z + distance * 0.75), t: 0,
    };
  };
  const MODE_BTN: Record<Mode, string> = { walk: 'V  Vista aérea', drive: 'V  Vista aérea', aerial: 'V  Ir a pie' };
  const applyMode = () => {
    controls.enabled = mode === 'aerial';
    document.body.dataset.mode = mode;
    $('mode-btn').textContent = MODE_BTN[mode];
    $('car-btn').textContent = mode === 'drive' ? 'F  Bajar del coche' : 'F  Coche';
    $('action-btn').textContent = mode === 'drive' ? 'Espacio  Freno de mano' : 'Espacio  Saltar';
    setShadowSize(mode === 'walk' ? 120 : mode === 'drive' ? 180 : 450);
    scene.fog = mode === 'aerial' ? new THREE.Fog('#e9d9bd', 500, 2400) : new THREE.Fog('#e9d9bd', 220, 1100);
    camera.near = mode === 'aerial' ? 1 : 0.3;
    // nada más allá de la niebla: las baldosas lejanas ni se procesan
    camera.far = mode === 'aerial' ? 3400 : 1200;
    sky.scale.setScalar((camera.far * 0.95) / 4000);
    camera.updateProjectionMatrix();
    player.root.visible = mode !== 'drive';
    if (mode !== 'aerial') streetView.reset();
  };
  const setMode = (next: Mode) => {
    if (next === 'aerial' && mode !== 'aerial') {
      missions.shortcut(); // en las contrarreloj no vale ir por el aire
      const at = mode === 'drive' ? car.pos : player.pos;
      controls.target.copy(at);
      camera.position.set(at.x + 140, at.y + 170, at.z + 220);
    }
    if (mode === 'aerial' && next !== 'aerial') descend = 1;
    mode = next;
    flight = null;
    keys.clear();
    applyMode();
  };
  const toggleMode = () => {
    if (mode !== 'aerial') return setMode('aerial');
    placeWalker(controls.target.x, controls.target.z); // aterriza donde mira la vista aérea
    camYaw = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
    setMode('walk');
  };

  /** Bajar a la calle desde el mapa (muñequito arrastrado o punto pinchado). */
  const dropAt = (kind: DropKind, x: number, z: number) => {
    // la cámara de calle mira en la misma dirección que la aérea, para no desorientar
    camYaw = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
    if (kind === 'drive') {
      if (!placeCar(x, z, 80)) return toast('No hay ninguna calzada cerca de ese punto');
      camYaw = car.yaw + Math.PI;
      camPitch = 0.28;
      setMode('drive');
    } else {
      if (!placeWalker(x, z)) return toast('No se puede bajar ahí');
      setMode('walk');
    }
  };

  /** F: subir o bajar del coche. A pie: tu coche si está cerca, uno del tráfico, o te lo traen a la calle más cercana. */
  const carAction = () => {
    if (mode === 'aerial') return;
    if (mode === 'drive') {
      if (Math.abs(car.speed) > 3) return toast('Para el coche antes de bajarte');
      car.doorPoint(player.pos);
      collider.resolve(player.pos, 0.6);
      player.place(player.pos.x, player.pos.z, player.pos.y);
      player.yaw = car.yaw;
      camYaw = car.yaw + Math.PI;
      return setMode('walk');
    }
    const near = (p: THREE.Vector3, r: number) => (p.x - player.pos.x) ** 2 + (p.z - player.pos.z) ** 2 < r * r;
    if (!(car.placed && near(car.pos, 4.5))) {
      const taken = CONFIG.carTakeover ? traffic.takeNearest(player.pos.x, player.pos.z, 4.5) : null;
      if (taken) car.place(taken.x, taken.z, taken.yaw, taken.color);
      else if (!placeCar(player.pos.x, player.pos.z, 40)) return toast('No hay ninguna calzada cerca para traer el coche');
    }
    camYaw = car.yaw + Math.PI;
    camPitch = 0.28;
    setMode('drive');
  };

  const streetView = new StreetView({
    canvas, camera,
    handles: Array.from(document.querySelectorAll<HTMLElement>('[data-drop]')),
    menu: $('drop-menu'),
    active: () => mode === 'aerial' && !flight,
    center: () => controls.target,
    isValid: (kind, x, z) => (kind === 'drive' ? finder.forDrive(x, z, 80) : finder.forWalk(x, z)) !== null,
    onDrop: dropAt,
  });
  scene.add(streetView.marker);

  const goTo = (key: PlaceKey) => {
    missions.shortcut();
    if (mode === 'aerial') return flyTo(key);
    const [x, z] = spots[key];
    if (mode === 'drive') placeCar(x, z);
    else placeWalker(x, z);
  };
  placeWalker(...spots[CONFIG.startPlace]);

  // ---- misiones ----
  const missions = new Missions({
    city,
    snap: (kind, x, z) => {
      const p = kind === 'drive' ? finder.forDrive(x, z, 80) : finder.forWalk(x, z, 60);
      return p ? [p.x, p.z] : null;
    },
    state: () => {
      const at = mode === 'drive' ? car.pos : player.pos;
      return { mode, x: at.x, z: at.z, speed: mode === 'drive' ? car.speed : 0 };
    },
    startAt: (kind, x, z, faceX, faceZ) => {
      const yaw = Math.atan2(faceX - x, faceZ - z);
      if (kind === 'drive') {
        const p = finder.forDrive(x, z, 80);
        if (!p) return false;
        car.place(p.x, p.z, yaw);
        camYaw = yaw + Math.PI;
        camPitch = 0.28;
        setMode('drive');
      } else {
        if (!placeWalker(x, z)) return false;
        player.yaw = yaw;
        camYaw = yaw + Math.PI;
        setMode('walk');
      }
      return true;
    },
    toast,
  });
  scene.add(missions.marker);

  const KEY_PLACES: Record<string, PlaceKey> = { Digit1: 'plaza', Digit2: 'catedral', Digit3: 'huerto', Digit4: 'puente' };
  addEventListener('keydown', (e) => {
    // no robar teclas a los botones y menús con foco
    if (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ')) return;
    keys.add(e.code);
    if (e.repeat) return;
    const go = KEY_PLACES[e.code];
    if (go) goTo(go);
    if (e.code === 'KeyV') toggleMode();
    if (e.code === 'KeyF') carAction();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  $('mode-btn').addEventListener('click', toggleMode);
  $('car-btn').addEventListener('click', carAction);
  // botón táctil de Espacio: saltar a pie, freno de mano en el coche (mientras se mantiene pulsado)
  const actionBtn = $('action-btn');
  actionBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); keys.add('Space'); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) actionBtn.addEventListener(ev, () => keys.delete('Space'));
  document.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.go as PlaceKey;
    if (Object.hasOwn(spots, key)) goTo(key);
  }));

  // ratón: arrastrar para girar la cámara, rueda para acercar
  let dragging = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'aerial' && e.pointerType === 'mouse') { dragging = true; canvas.setPointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (dragging) { dragging = false; canvas.releasePointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging || mode === 'aerial') return;
    camYaw -= e.movementX * 0.005;
    camPitch = Math.min(1.2, Math.max(0.05, camPitch + e.movementY * 0.004));
  });
  canvas.addEventListener('wheel', (e) => {
    if (mode === 'aerial') return;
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
    if (mode === 'aerial') return;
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

  // Sube a la GPU todas las baldosas de una vez, con la pantalla de carga aún puesta: si no, cada
  // baldosa se sube la primera vez que entra en la vista y da tirones al conducir o volar.
  setProgress(0.95, 'Preparando la vista');
  await frame();
  const culled: THREE.Object3D[] = [];
  scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
  renderer.compile(scene, camera);
  renderer.render(scene, camera);
  for (const o of culled) o.frustumCulled = true;

  setProgress(1, 'Listo');
  $('loader').classList.add('done');
  $('hud').hidden = false;
  setTimeout(() => $('loader').remove(), 900);

  // ?fps en la dirección muestra FPS, resolución y llamadas de dibujo (para probar en cada equipo)
  const fps = new URLSearchParams(location.search).has('fps') ? new FpsMeter(document.body) : null;
  let gameMinutes = 18 * 60 + 30; // 1 minuto de juego por segundo real
  let lastStreet = '';
  const timer = new THREE.Timer();
  timer.connect(document);
  let hudTimer = 0;
  const focus = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  const camWant = new THREE.Vector3();
  const camFree = new THREE.Vector3();

  const k = (a: string, b: string) => (keys.has(a) || keys.has(b) ? 1 : 0);

  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(0.05, timer.getDelta());

    if (mode !== 'aerial') {
      const right = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + touch.x;
      const back = k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp') + touch.z;
      let target: THREE.Vector3, height: number;
      if (mode === 'walk') {
        player.update(dt, { x: right, z: back, run: k('ShiftLeft', 'ShiftRight') === 1, jump: keys.has('Space') }, camYaw, collider);
        if (car.placed) car.blockWalker(player.pos);
        crowd.blockWalker(player.pos);
        target = player.pos;
        height = 1.6;
      } else {
        const throttle = Math.max(-1, Math.min(1, -back)), steer = Math.max(-1, Math.min(1, right));
        car.update(dt, { throttle, steer, handbrake: keys.has('Space') }, collider, traffic.near(car.pos.x, car.pos.z, 8));
        // la cámara se coloca sola detrás del coche salvo mientras se gira con el ratón
        if (!dragging && touch.look < 0) {
          let d = car.yaw + Math.PI - camYaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          camYaw += d * Math.min(1, dt * (Math.abs(car.speed) > 1 ? 3 : 0.6));
        }
        target = car.pos;
        height = 1.8;
      }
      const dist = mode === 'drive' ? Math.max(camDist, 9) : camDist;
      // cámara en tercera persona que no atraviesa paredes
      camTarget.set(target.x, target.y + height, target.z);
      camWant.set(
        target.x + Math.sin(camYaw) * Math.cos(camPitch) * dist,
        target.y + height + Math.sin(camPitch) * dist,
        target.z + Math.cos(camYaw) * Math.cos(camPitch) * dist,
      );
      camFree.copy(camWant);
      collider.resolve(camWant, 0.4);
      if (camFree.distanceToSquared(camWant) > 0.01) camWant.y = Math.max(camWant.y, target.y + 1.8);
      // nunca bajo el suelo en las cuestas
      camWant.y = Math.max(camWant.y, groundY(camWant.x, camWant.z) + 0.6);
      // al bajar del mapa la cámara desciende despacio; después sigue al jugador de cerca
      descend = Math.max(0, descend - dt / 1.2);
      camera.position.lerp(camWant, Math.min(1, dt * (descend > 0 ? 2 + (1 - descend) * 10 : 12)));
      // los golpes fuertes sacuden un poco la cámara
      if (mode === 'drive' && car.impact > 0.5) {
        const s = Math.min(0.35, car.impact * 0.03);
        camera.position.x += (Math.random() - 0.5) * s;
        camera.position.y += (Math.random() - 0.5) * s;
      }
      camera.lookAt(camTarget);
      focus.copy(target);
    } else {
      if (flight) {
        flight.t = Math.min(1, flight.t + dt / 1.6);
        const e = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (-2 * flight.t + 2) ** 3 / 2;
        controls.target.lerpVectors(flight.from, flight.to, e);
        camera.position.lerpVectors(flight.camFrom, flight.camTo, e);
        if (flight.t >= 1) flight = null;
      }
      controls.update();
      focus.copy(controls.target);
    }

    const me = mode === 'drive' ? car.pos : player.pos;
    traffic.update(dt, me, mode !== 'drive' && car.placed ? car.pos : null);
    crowd.update(
      dt, me, mode === 'drive' ? { x: car.pos.x, z: car.pos.z, vx: car.vel.x, vz: car.vel.z, yaw: car.yaw } : null,
      { x: focus.x, z: focus.z, r: mode === 'aerial' ? 320 : 230 },
    );

    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(sunDir, 800);
    sky.position.copy(camera.position);

    labels.update(camera, mode !== 'aerial' ? camTarget : focus, innerWidth, innerHeight);
    missions.update(dt, camera);

    hudTimer += dt;
    gameMinutes += dt;
    if (hudTimer > 0.2) {
      hudTimer = 0;
      if (mode === 'drive') $('speed').textContent = `${car.kmh} km/h`;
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
    resolution.update();
    fps?.update(dt, renderer, resolution.scale);
  });
}

main().catch((e) => {
  console.error(e);
  $('load-label').textContent = String(e.message ?? e);
  $('loader').classList.add('error');
});
