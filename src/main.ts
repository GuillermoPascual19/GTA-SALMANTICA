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
import { Collider, blockBody, nearestOnSpine, type Obstacle } from './physics';
import { PLAYER_HEFT, PlayerCar } from './vehicle';
import { SpawnFinder } from './spawn';
import { StreetView, type DropKind } from './streetview';
import { Missions } from './missionHud';
import { CONFIG, urlNumber, type PlaceKey } from './config';
import { $, showFatal } from './dom';
import { FollowCamera } from './followCamera';
import { Input } from './input';
import { findPlace, loadCity } from './loader';
import { createRenderer, Daylight, warmUp } from './scene';
import { bridgeRails, groundY } from './terrain';
import { Signals } from './signals';
import { ParkedCars } from './parked';
import { Police } from './police';
import { Combo, POINTS_PER_EURO, Stunts, praise } from './combo';
import { Frogs } from './frogs';
import { placeOf } from './missions';
import { PIGEON_PLACES, Pigeons } from './pigeons';
import { Edges, Skater } from './skate';
import { Minimap, type Blip } from './minimap';
import { Props } from './props';
import { Sound } from './sound';
import { SkidMarks, Smoke, Sparks } from './fx';
import { MAX_STARS, Progress, REWARD, Wanted, euros } from './game';
import { CARS, type CarModel } from './models';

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
  const built = buildCity(city);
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
  const signals = new Signals(city);
  traffic.light = (s) => signals.state(s);
  const parked = new ParkedCars(city, lowEnd ? 0.45 : 0.72);
  scene.add(traffic.group, crowd.group, signals.group, parked.group);
  // fachadas (altura infinita) y pretiles de los puentes (solo a su altura: se puede pasar por debajo)
  const collider = new Collider([...built.walls, ...bridgeRails()]);
  crowd.collider = collider;
  const finder = new SpawnFinder(city, walk, drive);
  if (CONFIG.debug) console.info('[salmantica]', JSON.stringify({ ...built.stats, coches: traffic.count, aparcados: parked.count, peatones: crowd.count, osm: city.meta.osmTimestamp }));

  const labels = new StreetIndex(city);
  const spots: Record<PlaceKey, [number, number]> = {
    plaza: findPlace(city, /^plaza mayor$/i, [0, 0]),
    catedral: findPlace(city, /catedral nueva|catedral de salamanca|catedral/i, [-130, 485]),
    huerto: findPlace(city, /calixto/i, [-230, 520]),
    puente: findPlace(city, /puente romano/i, [-300, 880]),
  };

  // ---- jugador a pie y su coche ----
  const player = new Player(CONFIG.walkSpeed, CONFIG.runSpeed);
  const car = new PlayerCar(CONFIG.carMaxKmh / 3.6);
  const police = new Police(drive, finder, (CONFIG.carMaxKmh * 0.95) / 3.6);
  car.heft = PLAYER_HEFT;
  const smoke = new Smoke(), rubber = new Smoke('#d9d4cc', 0.09, 60, 0.95, 0.7, 0.5), marks = new SkidMarks(), sparks = new Sparks(), props = new Props(built.group);
  scene.add(player.root, car.mesh, police.group, smoke.mesh, rubber.mesh, marks.mesh, sparks.mesh);

  // ---- partida: dinero, búsqueda y ranas doradas ----
  let store: Storage | undefined;
  try { store = localStorage; } catch { /* sin almacenamiento: no se guarda */ }
  const progress = new Progress(store), wanted = new Wanted(), sound = new Sound();
  const frogs = new Frogs(city, (x, z) => {
    // apartadas del punto donde se aparece con las teclas 1 a 4: hay que dar con ellas
    const at = Object.values(spots), clear = (px: number, pz: number) => at.every(([sx, sz]) => Math.hypot(sx - px, sz - pz) > 12);
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4, r = i * 0.9, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (clear(px, pz) && !finder.inside(px, pz)) return { x: px, z: pz };
    }
    return finder.forWalk(x, z, 60);
  }, progress.frogs);
  scene.add(frogs.mesh);

  // ---- monopatín, combos y palomas ----
  const combo = new Combo(), stunts = new Stunts(combo);
  // los bordes por los que deslizarse se calculan la primera vez que se coge la tabla
  let skater: Skater | null = null;
  const flockSpots: [number, number][] = [];
  for (const re of PIGEON_PLACES) {
    const p = placeOf(city, re);
    if (p && flockSpots.every(([x, z]) => Math.hypot(x - p[0], z - p[1]) > 25)) flockSpots.push(p);
  }
  const pigeons = new Pigeons(flockSpots, (x, z) => !finder.inside(x, z));
  scene.add(pigeons.group);
  const minimap = new Minimap(city, $<HTMLCanvasElement>('minimap'));
  for (const ev of ['keydown', 'pointerdown'] as const) addEventListener(ev, () => sound.start());

  type Mode = 'walk' | 'drive' | 'skate' | 'aerial';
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
    if (mode === 'skate') skater?.mount(player.pos, skater.yaw);
    return true;
  };
  /** Pone el coche del jugador en la calzada más cercana a (x, z). */
  const placeCar = (x: number, z: number, maxR = 250, color?: string, model?: CarModel) => {
    const p = finder.forDrive(x, z, maxR);
    if (!p) return false;
    car.place(p.x, p.z, p.yaw, color, model);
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
  const MODE_BTN: Record<Mode, string> = { walk: 'V  Vista aérea', drive: 'V  Vista aérea', skate: 'V  Vista aérea', aerial: 'V  Ir a pie' };
  const applyMode = () => {
    controls.enabled = mode === 'aerial';
    document.body.dataset.mode = mode;
    $('mode-btn').textContent = MODE_BTN[mode];
    $('car-btn').textContent = mode === 'drive' ? 'F  Bajar del coche' : 'F  Coche';
    $('action-btn').textContent = mode === 'drive' ? 'Espacio  Freno de mano' : mode === 'skate' ? 'Espacio  Ollie' : 'Espacio  Saltar';
    $('skate-btn').textContent = mode === 'skate' ? 'T  Dejar la tabla' : 'T  Monopatín';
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
    if (mode === 'skate' && next !== 'skate') skater?.dismount(player);
    if (next !== mode) { combo.drop(); stunts.reset(); }
    mode = next;
    leaving = false;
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
  let leaving = false; // ha pulsado F en marcha: frena y se baja
  const carAction = () => {
    if (mode === 'aerial') return;
    if (mode === 'drive') {
      leaving = Math.hypot(car.vel.x, car.vel.z) > 3;
      if (leaving) return;
      car.doorPoint(player.pos);
      collider.resolve(player.pos, 0.6);
      player.place(player.pos.x, player.pos.z, player.pos.y);
      player.yaw = car.yaw;
      follow.behind(car.yaw);
      return setMode('walk');
    }
    const near = (p: THREE.Vector3, r: number) => (p.x - player.pos.x) ** 2 + (p.z - player.pos.z) ** 2 < r * r;
    if (!(car.placed && near(car.pos, 4.5))) {
      const { x, z } = player.pos;
      const driven = CONFIG.carTakeover ? traffic.takeNearest(x, z, 3.2) : null, taken = driven ?? (CONFIG.carTakeover ? parked.takeNearest(x, z, 3.2) : null);
      if (taken) {
        car.place(taken.x, taken.z, taken.yaw, taken.color, taken.model);
        crime(driven ? 0.5 : 0.25);
        toast(CARS[taken.model].name);
      }
      else if (!placeCar(player.pos.x, player.pos.z, 40)) return toast('No hay ninguna calzada cerca para traer el coche');
    }
    follow.behind(car.yaw, true);
    setMode('drive');
  };

  /** T: subirse al monopatín o dejarlo. */
  const skateAction = () => {
    if (mode === 'aerial') return;
    if (mode === 'drive') return toast('Baja del coche para coger el monopatín');
    if (mode === 'skate' && skater) {
      if (!skater.grounded) return;
      player.place(skater.pos.x, skater.pos.z, skater.pos.y);
      player.yaw = skater.yaw;
      return setMode('walk');
    }
    if (!player.grounded) return;
    if (!skater) {
      skater = new Skater(new Edges(city.roads, bridgeRails()), combo);
      scene.add(skater.board);
    }
    skater.mount(player.pos, player.yaw, player.speed);
    follow.behind(player.yaw, true);
    setMode('skate');
  };

  /** Suma un delito y avisa si la policía empieza a buscarte. */
  const crime = (amount: number) => { if (wanted.commit(amount)) toast(wanted.stars === 1 ? 'La policía te busca' : `Te buscan: ${wanted.stars} estrellas`); };

  /** R: taller exprés. Arregla el coche, lo pinta de otro color y despista a la policía si no te está viendo. */
  const REPAIR = 100;
  const garage = () => {
    if (mode !== 'drive') return;
    if (Math.abs(car.speed) > 2) return toast('Para el coche para arreglarlo');
    if (policeSees()) return toast('Con la policía delante, no');
    if (!progress.pay(REPAIR)) return toast(`Arreglar y pintar cuesta ${euros(REPAIR)}: haz misiones o busca ranas doradas`);
    const colors = car.spec.colors;
    car.repair(colors[Math.floor(Math.random() * colors.length)]);
    wanted.clear();
    sound.coin();
    toast('Coche como nuevo');
  };
  const policeSees = () => {
    const at = mode === 'drive' ? car.pos : player.pos;
    return police.cars.some((c) => Math.hypot(c.pos.x - at.x, c.pos.z - at.z) < 75);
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
    reward: (medal) => {
      const pay = REWARD[medal ?? 'ninguna'];
      progress.earn(pay);
      sound.prize();
      return `+${euros(pay)}`;
    },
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
      if (code === 'KeyT') skateAction();
      if (code === 'KeyR') garage();
      if (code === 'KeyN') toast(sound.toggle() ? 'Sonido apagado' : 'Sonido encendido');
      if (code === 'KeyH' && mode === 'drive') traffic.honk(car.pos.x, car.pos.z);
    },
  });
  // botón táctil de Espacio: saltar a pie, freno de mano en el coche (mientras se mantiene pulsado)
  input.bindButton($('action-btn'), 'Space');
  for (const [id, code] of [['flip-btn', 'KeyJ'], ['grab-btn', 'KeyK'], ['grind-btn', 'KeyL']]) input.bindButton($(id), code);
  $('skate-btn').addEventListener('click', skateAction);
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
  let hudTimer = 0, mapTimer = 1;
  let lastHud = '';
  const focus = new THREE.Vector3();

  /** Todo lo que un vehículo puede encontrarse cerca de un punto. */
  const vehiclesNear = (x: number, z: number, own: boolean): Obstacle[] =>
    [...traffic.near(x, z, 9), ...parked.near(x, z, 9), ...(own && car.placed ? [car.obstacle] : [])];
  /** Ante quién frena el tráfico. */
  const hazards = () => {
    const at = mode === 'drive' ? car.pos : player.pos, list: { x: number; z: number; r: number }[] = [];
    if (mode !== 'drive') list.push({ x: player.pos.x, z: player.pos.z, r: 0.5 });
    for (const c of car.placed ? [car, ...police.cars] : police.cars)
      for (const k of [-0.7, 0, 0.7]) list.push({ x: c.pos.x + Math.sin(c.yaw) * k * c.spec.L * 0.5, z: c.pos.z + Math.cos(c.yaw) * k * c.spec.L * 0.5, r: c.spec.W / 2 });
    for (const w of crowd.walkers) if (Math.abs(w.x - at.x) < 90 && Math.abs(w.z - at.z) < 90) list.push({ x: w.x, z: w.z, r: 0.4 });
    return list;
  };
  /** Metros libres entre el coche del jugador y el vehículo en marcha más cercano. */
  const clearance = () => {
    let d = Infinity;
    const { x, z } = car.pos, fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), half = car.spec.L / 2 - car.spec.W / 2;
    for (const o of [...traffic.near(x, z, 9), ...police.obstacles]) for (const k of [-half, 0, half]) {
      const p = { x: x + fx * k, z: z + fz * k }, s = nearestOnSpine(p, o);
      d = Math.min(d, Math.hypot(p.x - s.x, p.z - s.z) - s.r - car.spec.W / 2);
    }
    return d;
  };
  const comboEl = $('combo'), comboNames = $('combo-names'), comboScore = $('combo-score'), comboLeft = $('combo-left'), balanceEl = $('balance');
  let lastCombo = '';
  /** Cobra el combo si se ha acabado y lo pinta. */
  const updateCombo = (dt: number) => {
    const riding = mode === 'skate' ? skater : null;
    const won = combo.update(dt, riding ? riding.busy : mode === 'drive' && (!car.grounded || car.skid > 0.45));
    if (won >= POINTS_PER_EURO * 5) {
      const pay = Math.round(won / POINTS_PER_EURO), best = progress.record(won);
      progress.earn(pay);
      sound.coin();
      toast(`${praise(won)} ${won.toLocaleString('es-ES')} puntos · +${euros(pay)}${best ? ' · Tu mejor combo' : ''}`);
    }
    const names = combo.lines.map((l) => (l.times > 1 ? `${l.name} ×${l.times}` : l.name)).slice(-5).join(' + '), text = combo.active ? `${names}|${combo.base} × ${combo.mult}` : '';
    if (text !== lastCombo) {
      lastCombo = text;
      comboEl.hidden = !text;
      if (text) { comboNames.textContent = names; comboScore.textContent = `${combo.base.toLocaleString('es-ES')} × ${combo.mult}`; }
    }
    if (text) comboLeft.style.transform = `scaleX(${combo.left})`;
    const tipping = !!riding && (riding.manual || riding.state === 'grind');
    if (balanceEl.hidden === tipping) balanceEl.hidden = !tipping;
    if (tipping) (balanceEl.firstElementChild as HTMLElement).style.left = `${50 + riding.balance * 48}%`;
  };
  const blips = () => {
    const list: Blip[] = frogs.left.map((f) => ({ x: f.x, z: f.z, color: '#f2b52c' }));
    if (mode !== 'drive' && car.placed) list.push({ x: car.pos.x, z: car.pos.z, color: '#f4ead8', shape: 'cuadro' });
    if (missions.marker.visible) list.push({ x: missions.target.x, z: missions.target.z, color: '#ff8a4a', shape: 'cuadro', pin: true });
    for (const c of police.cars) list.push({ x: c.pos.x, z: c.pos.z, color: '#4b86ff', pin: true });
    return list;
  };
  const arrested = () => {
    const paid = progress.fine(150);
    sound.busted();
    police.clear();
    car.mesh.visible = false;
    placeWalker(...spots.plaza);
    setMode('walk');
    missions.shortcut();
    toast(paid ? `Detenido. Multa de ${euros(paid)}` : 'Detenido. Esta vez, sin multa');
  };

  traffic.collider = collider;
  traffic.around = (x, z) => [...vehiclesNear(x, z, true), ...police.obstacles];

  const step = (now: number) => {
    timer.update(now);
    const dt = Math.min(0.05, timer.getDelta());
    let throttle = 0;
    input.poll(dt);

    if (mode !== 'aerial') {
      const move = input.move;
      if (mode === 'walk') {
        player.update(dt, { x: move.x, z: move.z, run: input.run, jump: input.action }, follow.yaw, collider);
        if (car.placed) {
          // el coche vacío también recibe golpes
          if (car.vel.lengthSq() > 0.01) car.update(dt, { throttle: 0, steer: 0, handbrake: true }, collider, [...vehiclesNear(car.pos.x, car.pos.z, false), ...police.obstacles]);
          car.blockWalker(player.pos);
        }
        follow.relax(dt);
        blockBody(player.pos, [...traffic.near(player.pos.x, player.pos.z, 3), ...parked.near(player.pos.x, player.pos.z, 6), ...police.obstacles]);
        crowd.blockWalker(player.pos);
        follow.update(dt, player.pos, { height: 1.45 }, collider);
        focus.copy(player.pos);
      } else if (mode === 'skate' && skater) {
        const near = [...vehiclesNear(player.pos.x, player.pos.z, true), ...police.obstacles, ...props.near(player.pos.x, player.pos.z)];
        skater.update(dt, { x: move.x, z: move.z, ollie: input.action, ...input.tricks }, collider, near);
        player.pos.copy(skater.pos);
        player.speed = Math.hypot(skater.vel.x, skater.vel.z);
        skater.pose(dt, player, move.z < -0.1);
        const { pop, land, bail } = skater.events;
        if (pop) sound.pop();
        if (land > 1) sound.touchdown(land);
        if (bail) {
          const lost = combo.drop();
          sound.crash(3);
          toast(lost ? `${bail}: pierdes ${lost.toLocaleString('es-ES')} puntos` : bail);
        }
        follow.chase(dt, { pos: skater.pos, vel: skater.vel, yaw: skater.heading, yawRate: skater.grounded ? skater.yawRate : 0, speed: skater.speed, push: skater.push }, 1.2, 4.6, { looking: input.looking, back: input.back, shake: bail ? 0.12 : 0 }, collider);
        focus.copy(player.pos);
      } else {
        const wheel = input.drive, before = car.impact, health = car.health, was = Math.abs(car.speed);
        throttle = wheel.throttle;
        if (throttle > 0) leaving = false; // se lo ha pensado mejor
        else if (leaving) throttle = car.speed > 1 ? -1 : 0;
        car.update(dt, { throttle, steer: wheel.steer, handbrake: input.action }, collider, [...vehiclesNear(car.pos.x, car.pos.z, false), ...police.obstacles, ...props.near(car.pos.x, car.pos.z)]);
        const lamps = props.knock({ x: car.pos.x, z: car.pos.z, yaw: car.yaw, vx: car.vel.x, vz: car.vel.z, half: car.spec.L / 2, wide: car.spec.W / 2 });
        if (lamps) {
          car.bump(1.2, 4);
          sound.clank();
          crime(0.15);
        }
        if (car.scrape.v > 5) sparks.emit(2, car.scrape.x, car.pos.y + 0.45, car.scrape.z, car.vel.x, car.vel.z);
        if (car.impact > before + 1.5) {
          sound.crash(car.impact);
          if (car.impact > 4 && was > 4 && police.cars.some((c) => Math.hypot(c.pos.x - car.pos.x, c.pos.z - car.pos.z) < 6)) crime(0.6);
        }
        if (car.health === 0 && health > 0) toast(`Motor averiado: bájate (F) o arréglalo (R, ${euros(REPAIR)})`);
        const hit = car.impact > before + 1.5 ? car.impact : 0;
        const lost = stunts.update(dt, { speed: car.speed, skid: car.skid, air: !car.grounded, crash: hit, gap: clearance() });
        if (lost > 500) toast(`Golpe: pierdes ${lost.toLocaleString('es-ES')} puntos`);
        // la cámara se coloca sola detrás del coche salvo mientras se gira a mano
        // los golpes fuertes sacuden un poco la cámara
        const shake = car.impact > 0.5 ? Math.min(0.16, car.impact * 0.014) : 0;
        follow.chase(dt, car, 1.05 + car.spec.H * 0.35, 2.6 + car.spec.L * 1.1, { looking: input.looking, back: input.back, shake }, collider);
        focus.copy(car.pos);
        if (leaving && Math.hypot(car.vel.x, car.vel.z) < 3) carAction();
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
    signals.update(dt);
    traffic.update(dt, hazards(), focus);
    parked.update(focus.x, focus.z);
    parked.slide(dt, collider, (x, z) => [...vehiclesNear(x, z, true), ...police.obstacles]);
    props.update(dt, focus.x, focus.z);
    crowd.update(
      dt, focus, mode === 'drive' ? car.threat : mode === 'skate' && skater ? skater.threat : null,
      { x: focus.x, z: focus.z, r: mode === 'aerial' ? 320 : 160 },
    );
    // un atropello frena un poco el coche (el peatón pesa ~1/18 de lo que pesa él) y sacude la cámara
    if (crowd.hits.count > 0 && mode === 'drive') {
      car.bump(crowd.hits.dv, crowd.hits.speed * 0.25);
      sound.crash(crowd.hits.speed * 0.5);
      crime(crowd.hits.count);
    }

    if (crowd.hits.count > 0 && mode === 'skate' && skater && skater.state !== 'down') {
      skater.bail('¡Mira por dónde vas!');
      combo.drop();
      sound.crash(4);
      toast('¡Mira por dónde vas!');
      crime(0.25);
    }
    if (mode !== 'aerial') updateCombo(dt);
    const pace = mode === 'drive' ? Math.abs(car.speed) : mode === 'aerial' ? 0 : player.speed;
    if (pigeons.update(dt, focus, mode === 'aerial' ? [] : [{ x: me.x, z: me.z, v: pace }]) > 0) sound.flutter();
    sound.board(mode === 'skate' && skater?.grounded ? skater.speed : 0, mode === 'skate' && skater?.state === 'grind');

    // ---- policía, daños y ranas ----
    police.update(dt, wanted.stars, me, mode !== 'drive' || Math.abs(car.speed) < 4, collider, (x, z) => vehiclesNear(x, z, true));
    if (mode !== 'aerial') {
      const nearest = police.cars.reduce((d, c) => Math.min(d, Math.hypot(c.pos.x - me.x, c.pos.z - me.z)), Infinity);
      const slow = mode === 'drive' ? Math.abs(car.speed) < 1.5 : player.speed < 3.5;
      if (wanted.update(dt, nearest < 75, nearest < (mode === 'drive' ? 7.5 : 9) && slow)) arrested();
      const frog = frogs.update(dt, me.x, me.z);
      if (frog && progress.findFrog(frog.id)) {
        const total = frogs.all.length, n = total - frogs.left.length, prize = n === total ? 3000 : 200;
        progress.earn(prize);
        if (n === total) sound.prize(); else sound.coin();
        toast(n === total ? `¡Todas las ranas! +${euros(prize)}` : `Rana de ${frog.id} · ${n} / ${total} · +${euros(prize)}`);
      }
      sound.update(dt, {
        driving: mode === 'drive' && car.health > 0, speed: car.speed, throttle, skid: car.skid, air: !car.grounded, horn: input.horn, walk: mode === 'walk' && player.grounded ? player.speed : 0,
        siren: wanted.stars > 0 ? Math.max(0, 1 - nearest / 160) : 0, big: car.spec.L > 5,
      });
    } else sound.update(dt, { driving: false, speed: 0, throttle: 0, skid: 0, air: false, horn: false, walk: 0, siren: 0, big: false });
    const skid = mode === 'drive' ? car.skid : 0, wheels = car.rearWheels(), puff = wheels[Math.random() < 0.5 ? 0 : 1];
    marks.update(wheels, skid, car.pos.y);
    rubber.update(dt, skid > 0.6 ? 55 * skid : 0, puff.x, car.pos.y + 0.12, puff.z);
    sparks.update(dt);
    const hood = car.spec.L / 2 - 0.6;
    smoke.update(dt, car.placed && car.health < 35 ? (car.health > 0 ? 4 : 10) : 0, car.pos.x + Math.sin(car.yaw) * hood, car.pos.y + car.spec.cowl, car.pos.z + Math.cos(car.yaw) * hood);

    daylight.update(focus, camera);

    missions.update(dt, camera);

    if (mode !== 'aerial' && (mapTimer += dt) > 0.05) {
      mapTimer = 0;
      if (mode === 'drive') $('speed').textContent = `${car.kmh} km/h`;
      minimap.draw(me.x, me.z, follow.yaw, mode === 'drive' ? car.yaw : player.yaw, blips());
    }
    hudTimer += dt;
    gameMinutes += dt;
    if (hudTimer > 0.2) {
      hudTimer = 0;
      const hud = `${progress.money}|${wanted.stars}|${Math.ceil(car.health / 5)}|${frogs.left.length}`;
      if (hud !== lastHud) {
        lastHud = hud;
        $('money').textContent = euros(progress.money);
        $('stars').textContent = '★'.repeat(wanted.stars) + '☆'.repeat(MAX_STARS - wanted.stars);
        $('stars').hidden = wanted.stars === 0;
        $('stars').setAttribute('aria-label', `Búsqueda policial: ${wanted.stars} de ${MAX_STARS}`);
        $('health-bar').style.transform = `scaleX(${car.health / 100})`;
        $('health').classList.toggle('low', car.health < 35);
        $('frogs').textContent = `Ranas ${frogs.all.length - frogs.left.length} / ${frogs.all.length}`;
      }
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
