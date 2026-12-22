import { facadeCredits, facadePages, loadFacades } from './textures';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import '@fontsource/big-shoulders-display/800';
import '@fontsource/big-shoulders-display/500';
import './style.css';
import { buildCity } from './city';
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
import { CONFIG, urlNumber, type PlaceKey } from './config';
import { $, showFatal } from './dom';
import { FollowCamera } from './followCamera';
import { Input } from './input';
import { fetchOptional, findPlace, loadCity } from './loader';
import { createRenderer, Daylight, warmUp } from './scene';
import { bridgeRails, groundY } from './terrain';

function setProgress(f: number, label?: string) {
  $('load-bar').style.transform = `scaleX(${f})`;
  $('load-pct').textContent = `${Math.round(f * 100)} %`;
  if (label) $('load-label').textContent = label;
}
const frame = () => new Promise((r) => setTimeout(r, 16));

/** Lado de las baldosas en m. `?tile=` lo cambia para medir; muy pequeño colgaría la carga con miles de mallas. */
const TILE = urlNumber('tile', 80, 5000) ?? 320;

async function main() {
  const canvas = $<HTMLCanvasElement>('game');
  // Calidad adaptativa: móviles y equipos modestos renderizan a menos resolución y con menos gente.
  const lowEnd = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
  const renderer = createRenderer(canvas, !lowEnd);
  // Resolución adaptativa: parte de como mucho 1,5 (2 en pantallas retina cuesta el doble de
  // píxeles y apenas se nota en movimiento) y baja sola si el equipo no llega a ~50 FPS.
  // ?res=0.5…1 fija la escala (para comparar equipos o si se prefiere nitidez a fluidez)
  const fixedRes = urlNumber('res', 0.25, 1);
  const resolution = new AdaptiveResolution(renderer, Math.min(devicePixelRatio, lowEnd ? 1.25 : 1.5), fixedRes);
  // Si la GPU se reinicia (suspender el portátil, actualizar el controlador) el lienzo se queda en negro. three.js
  // vuelve a subirlo todo cuando el navegador recupera el contexto; si no lo recupera, se ofrece recargar.
  let lost = 0;
  canvas.addEventListener('webglcontextlost', () => {
    lost = window.setTimeout(() => showFatal('La tarjeta gráfica ha dejado de responder.'), 5000);
  });
  canvas.addEventListener('webglcontextrestored', () => clearTimeout(lost));

  const scene = new THREE.Scene();
  const daylight = new Daylight(scene);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 25;
  controls.maxDistance = 1800;
  controls.screenSpacePanning = false;
  controls.enabled = false;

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
  const pageList = facadePages(await fetchOptional<unknown>('facades/pages.json'));
  const pages = await Promise.all(pageList.map(path =>
    fetchOptional<unknown>(path + 'manifest.json')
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
  crowd.collider = collider;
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
  const follow = new FollowCamera(camera);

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
    scene.fog = mode === 'aerial' ? new THREE.Fog('#e9d9bd', 500, 2400) : new THREE.Fog('#e9d9bd', 220, 1100);
    camera.near = mode === 'aerial' ? 1 : 0.3;
    // nada más allá de la niebla: las baldosas lejanas ni se procesan
    camera.far = mode === 'aerial' ? 3400 : 1200;
    daylight.configure(mode === 'walk' ? 120 : mode === 'drive' ? 180 : 450, camera.far);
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
    if (mode === 'aerial' && next !== 'aerial') follow.startDescent();
    mode = next;
    flight = null;
    input.clearKeys();
    applyMode();
  };
  const toggleMode = () => {
    if (mode !== 'aerial') return setMode('aerial');
    placeWalker(controls.target.x, controls.target.z); // aterriza donde mira la vista aérea
    follow.alignWith(camera.position, controls.target);
    setMode('walk');
  };

  /** Bajar a la calle desde el mapa (muñequito arrastrado o punto pinchado). */
  const dropAt = (kind: DropKind, x: number, z: number) => {
    // la cámara de calle mira en la misma dirección que la aérea, para no desorientar
    follow.alignWith(camera.position, controls.target);
    if (kind === 'drive') {
      if (!placeCar(x, z, 80)) return toast('No hay ninguna calzada cerca de ese punto');
      follow.behind(car.yaw, true);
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
      follow.behind(car.yaw);
      return setMode('walk');
    }
    const near = (p: THREE.Vector3, r: number) => (p.x - player.pos.x) ** 2 + (p.z - player.pos.z) ** 2 < r * r;
    if (!(car.placed && near(car.pos, 4.5))) {
      const taken = CONFIG.carTakeover ? traffic.takeNearest(player.pos.x, player.pos.z, 4.5) : null;
      if (taken) car.place(taken.x, taken.z, taken.yaw, taken.color);
      else if (!placeCar(player.pos.x, player.pos.z, 40)) return toast('No hay ninguna calzada cerca para traer el coche');
    }
    follow.behind(car.yaw, true);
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
        follow.behind(yaw, true);
        setMode('drive');
      } else {
        if (!placeWalker(x, z)) return false;
        player.yaw = yaw;
        follow.behind(yaw);
        setMode('walk');
      }
      return true;
    },
    toast,
  });
  scene.add(missions.marker);

  const KEY_PLACES: Record<string, PlaceKey> = { Digit1: 'plaza', Digit2: 'catedral', Digit3: 'huerto', Digit4: 'puente' };
  const input = new Input(window, canvas, {
    onFoot: () => mode !== 'aerial',
    onLook: (dYaw, dPitch) => follow.look(dYaw, dPitch),
    onZoom: (dir) => follow.zoom(dir),
    onKey: (code) => {
      const go = KEY_PLACES[code];
      if (go) goTo(go);
      if (code === 'KeyV') toggleMode();
      if (code === 'KeyF') carAction();
    },
  });
  // botón táctil de Espacio: saltar a pie, freno de mano en el coche (mientras se mantiene pulsado)
  input.bindButton($('action-btn'), 'Space');
  $('mode-btn').addEventListener('click', toggleMode);
  $('car-btn').addEventListener('click', carAction);
  document.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.go as PlaceKey;
    if (Object.hasOwn(spots, key)) goTo(key);
  }));

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  applyMode();

  setProgress(0.95, 'Preparando la vista');
  await frame();
  warmUp(renderer, scene, camera);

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

  const step = (now: number) => {
    timer.update(now);
    const dt = Math.min(0.05, timer.getDelta());

    if (mode !== 'aerial') {
      const move = input.move;
      if (mode === 'walk') {
        player.update(dt, { x: move.x, z: move.z, run: input.run, jump: input.action }, follow.yaw, collider);
        if (car.placed) car.blockWalker(player.pos);
        crowd.blockWalker(player.pos);
        follow.update(dt, player.pos, { height: 1.6 }, collider);
        focus.copy(player.pos);
      } else {
        const throttle = Math.max(-1, Math.min(1, -move.z)), steer = Math.max(-1, Math.min(1, move.x));
        car.update(dt, { throttle, steer, handbrake: input.action }, collider, traffic.near(car.pos.x, car.pos.z, 8));
        // la cámara se coloca sola detrás del coche salvo mientras se gira a mano
        if (!input.looking) follow.easeBehind(car.yaw, dt * (Math.abs(car.speed) > 1 ? 3 : 0.6));
        // los golpes fuertes sacuden un poco la cámara
        const shake = car.impact > 0.5 ? Math.min(0.35, car.impact * 0.03) : 0;
        follow.update(dt, car.pos, { height: 1.8, minDist: 9, shake }, collider);
        focus.copy(car.pos);
      }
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
      dt, me, mode === 'drive' ? { x: car.pos.x, z: car.pos.z, y: car.pos.y, vx: car.vel.x, vz: car.vel.z, yaw: car.yaw } : null,
      { x: focus.x, z: focus.z, r: mode === 'aerial' ? 320 : 230 },
    );
    // un atropello frena un poco el coche (el peatón pesa ~1/18 de lo que pesa él) y sacude la cámara
    if (crowd.hits.count > 0 && mode === 'drive') car.bump(crowd.hits.dv, crowd.hits.speed * 0.25);

    daylight.update(focus, camera);

    labels.update(camera, mode !== 'aerial' ? follow.target : focus, innerWidth, innerHeight);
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
  };
  renderer.setAnimationLoop((now) => {
    try {
      step(now);
    } catch (e) {
      // un error en un fotograma dejaría la imagen congelada sin explicación
      renderer.setAnimationLoop(null);
      console.error(e);
      showFatal('El juego se ha parado por un error inesperado.');
    }
  });
}

main().catch((e) => {
  console.error(e);
  $('loader').classList.add('error');
  showFatal(e instanceof Error ? e.message : String(e));
});
