/**
 * Misiones: catálogo, colocación sobre los datos reales y la lógica de cada partida.
 *
 * Sin DOM ni three.js: todo se prueba en Node (tests/unit/web/missions.test.ts). La interfaz (HUD, menú y
 * marcadores 3D) está en missionHud.ts.
 */
import type { City } from './types';

/** Cómo hay que hacer la misión. */
export type Need = 'walk' | 'drive' | 'any';
export type Medal = 'oro' | 'plata' | 'bronce';

export interface Stop {
  name: string;
  x: number;
  z: number;
  /** Radio (m) en el que la parada cuenta como alcanzada. */
  r: number;
  /** Texto que aparece al llegar. */
  info?: string;
  /** Pista mientras se busca. */
  hint?: string;
  /** Búsqueda: solo se muestra una zona de este radio (m) alrededor de `zx`, `zz` hasta entrar en ella. */
  area?: number;
  zx?: number;
  zz?: number;
  /** Hay que parar el coche (menos de 3 m/s) para que cuente: recoger o dejar a alguien. */
  stop?: boolean;
}

export interface Mission {
  id: string;
  title: string;
  /** Etiqueta corta del tipo: «Ruta», «Contrarreloj», «Búsqueda», «Taxi». */
  tag: string;
  need: Need;
  brief: string;
  stops: Stop[];
  /** Las paradas se pueden hacer en cualquier orden (cuenta la más cercana). */
  anyOrder?: boolean;
  /** Punto de salida: el juego te lleva allí al empezar. Sin él, se empieza donde estés. */
  start?: { x: number; z: number; faceX: number; faceZ: number };
  /** Tiempo máximo en segundos (null: sin límite). */
  limit: number | null;
  /** Tiempo para el oro (s). La plata es +35 % y el bronce, acabar dentro del límite. */
  par: number | null;
  /** Se genera de nuevo cada vez (taxi). */
  random?: boolean;
}

// ---------------------------------------------------------------------------------------------------------
// Lugares
// ---------------------------------------------------------------------------------------------------------

const centroid = (r: number[]): [number, number] => {
  let x = 0, z = 0;
  for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; }
  return [x / (r.length / 2), z / (r.length / 2)];
};

/**
 * Posición de un lugar por su nombre en los datos: monumentos, plazas, parques, edificios y, por último, calles.
 * De una calle devuelve el punto de su trazado más cercano a su centro, para que caiga sobre la calzada.
 */
export function placeOf(city: City, re: RegExp): [number, number] | null {
  const lm = city.landmarks.find((l) => re.test(l.n));
  if (lm) return [lm.p[0], lm.p[1]];
  for (const list of [city.plazas, city.green, city.buildings] as { n?: string | null; r: number[] }[][]) {
    const hit = list.find((p) => p.n && re.test(p.n));
    if (hit) return centroid(hit.r);
  }
  const pts: number[] = [];
  for (const r of city.roads) if (r.n && re.test(r.n)) pts.push(...r.p);
  if (!pts.length) return null;
  const [cx, cz] = centroid(pts);
  let best: [number, number] = [pts[0], pts[1]], bd = Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const d = (pts[i] - cx) ** 2 + (pts[i + 1] - cz) ** 2;
    if (d < bd) { bd = d; best = [pts[i], pts[i + 1]]; }
  }
  return best;
}

/** Lleva un punto a un sitio alcanzable (la acera o la calzada más cercana). Lo da el juego (SpawnFinder). */
export type Snap = (need: 'walk' | 'drive', x: number, z: number) => [number, number] | null;

interface StopSpec {
  name: string;
  at: RegExp;
  /** Posición aproximada (de los datos de 2026) por si el nombre no aparece. */
  near: [number, number];
  info?: string;
  hint?: string;
}

/** Ritmo medio para el tiempo del oro: a pie corriendo o en coche, contando que las calles no van en línea recta. */
const PACE = { walk: { speed: 5.2, detour: 1.4 }, drive: { speed: 13, detour: 1.35 } } as const;

export function pathLength(points: [number, number][]) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return d;
}

/** Tiempos del oro y límite para un recorrido (s), redondeados a 5 s. */
export function timesFor(points: [number, number][], need: 'walk' | 'drive', perStop = 0) {
  const p = PACE[need];
  const par = (pathLength(points) * p.detour) / p.speed + perStop * (points.length - 1);
  const round = (s: number) => Math.ceil(s / 5) * 5;
  return { par: round(par), limit: round(par * 1.6 + 30) };
}

const RADIUS = { walk: 7, drive: 12, any: 10 } as const;

// ---------------------------------------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------------------------------------

const TOUR: StopSpec[] = [
  { name: 'Plaza Mayor', at: /^plaza mayor$/i, near: [-7, 4],
    info: 'Barroca, empezada en 1729 con proyecto de Alberto de Churriguera y terminada en 1755.' },
  { name: 'Casa de las Conchas', at: /^casa de las conchas$/i, near: [-146, 231],
    info: 'Palacio gótico de finales del siglo XV con unas 300 conchas en la fachada. Hoy es biblioteca pública.' },
  { name: 'La Clerecía', at: /^la clerecía$|^iglesia de la clerecía$/i, near: [-186, 252],
    info: 'Antiguo colegio de los jesuitas (siglos XVII y XVIII). Hoy es la Universidad Pontificia.' },
  { name: 'Fachada de la Universidad', at: /^fachada de la universidad/i, near: [-275, 397],
    info: 'Fachada plateresca de las Escuelas Mayores, de principios del siglo XVI. En ella se esconde la rana.' },
  { name: 'Catedral Nueva', at: /^catedral nueva/i, near: [-167, 491],
    info: 'Gótico tardío: se empezó en 1513 y no se terminó hasta 1733, ya con partes barrocas.' },
  { name: 'Huerto de Calixto y Melibea', at: /calixto/i, near: [-230, 520],
    info: 'Jardín junto a la muralla donde la tradición sitúa los encuentros de los amantes de La Celestina (1499).' },
  { name: 'Puente Romano', at: /^puente romano$/i, near: [-554, 879],
    info: 'Parte de la Vía de la Plata. Los arcos más cercanos a la ciudad son los de origen romano.' },
];

const CURIOSITIES: StopSpec[] = [
  { name: 'La rana', at: /^rana de la universidad$/i, near: [-276, 397],
    hint: 'Está en la fachada de la Universidad, sobre una calavera. Busca en el Patio de Escuelas.',
    info: 'Según la tradición, quien la encuentra sin ayuda aprueba los exámenes.' },
  { name: 'El astronauta', at: /^astronauta$/i, near: [-192, 446],
    hint: 'En la Puerta de Ramos de la Catedral Nueva, entre figuras de piedra.',
    info: 'Se talló en la restauración de 1992 como firma de su tiempo, igual que hacían los canteros antiguos.' },
  { name: 'La Cueva de Salamanca', at: /^cueva de salamanca$/i, near: [-52, 554],
    hint: 'En la Plaza de Carvajal, al este de las Catedrales, junto a la Torre de Villena.',
    info: 'Cuenta la leyenda que aquí el diablo enseñaba artes mágicas a siete estudiantes durante siete años.' },
  { name: 'La Casa de las Muertes', at: /^casa de las muertes$/i, near: [-199, -78],
    hint: 'En la calle Bordadores, al noroeste de la Plaza Mayor. Mira bien las ventanas.',
    info: 'Fachada del siglo XVI. Su nombre viene de las calaveras talladas en ella y de las leyendas que arrastra.' },
];

const VIEWPOINTS: StopSpec[] = [
  { name: 'Mirador de la Celestina', at: /^mirador de la celestina$/i, near: [-168, 617] },
  { name: 'Mirador del Jardín de la Merced', at: /^mirador del jardín de la merced$/i, near: [-471, 596] },
  { name: 'Mirador del Cerro de San Vicente', at: /^mirador del cerro de san vicente$/i, near: [-799, 434] },
  { name: 'Mirador de los Irlandeses', at: /^mirador de los irlandeses$/i, near: [-487, 140] },
];

const RONDA: StopSpec[] = [
  { name: 'Gran Vía', at: /^calle gran vía$/i, near: [285, 14] },
  { name: 'Plaza de España', at: /^plaza de españa$/i, near: [437, -380] },
  { name: 'Avenida de Mirat', at: /^avenida de mirat$/i, near: [227, -497] },
  { name: 'Puerta Zamora', at: /^puerta zamora$/i, near: [53, -560] },
  { name: 'Paseo de Carmelitas', at: /^paseo de carmelitas$/i, near: [-165, -441] },
  { name: 'Paseo de San Vicente', at: /^paseo de san vicente$/i, near: [-699, 68] },
  { name: 'Paseo de San Gregorio', at: /^paseo de san gregorio$/i, near: [-579, 588] },
  { name: 'Paseo del Rector Esperabé', at: /^paseo del rector esperabé$/i, near: [-10, 698] },
  { name: 'Paseo de Canalejas', at: /^paseo de canalejas$/i, near: [434, 179] },
];

function resolve(city: City, snap: Snap, specs: StopSpec[], need: Need): Stop[] {
  return specs.map((s) => {
    const [px, pz] = placeOf(city, s.at) ?? s.near;
    const [x, z] = snap(need === 'drive' ? 'drive' : 'walk', px, pz) ?? [px, pz];
    return { name: s.name, x, z, r: RADIUS[need], info: s.info, hint: s.hint };
  });
}

/** Zona de búsqueda: un círculo que contiene el punto, pero no centrado en él (si no, no habría que buscar). */
function searchArea(stop: Stop, radius: number, seed: number): Stop {
  const a = seed * 2.39996, d = radius * 0.45;
  return { ...stop, area: radius, zx: stop.x + Math.cos(a) * d, zz: stop.z + Math.sin(a) * d };
}

const toPoints = (s: Stop[]) => s.map((p) => [p.x, p.z] as [number, number]);

/** Misiones fijas, colocadas sobre la ciudad cargada. */
export function buildMissions(city: City, snap: Snap): Mission[] {
  const list: Mission[] = [];

  const tour = resolve(city, snap, TOUR, 'any');
  list.push({
    id: 'imprescindibles', title: 'Salamanca imprescindible', tag: 'Ruta', need: 'any',
    brief: 'Siete paradas por el casco histórico, de la Plaza Mayor al Puente Romano. Sin prisa: a pie o en coche.',
    stops: tour, limit: null, par: null,
  });

  const cur = resolve(city, snap, CURIOSITIES, 'walk').map((s, i) => searchArea({ ...s, r: 9 }, 40, i + 1));
  list.push({
    id: 'curiosidades', title: 'Rana, astronauta y diablo', tag: 'Búsqueda', need: 'walk', anyOrder: true,
    brief: 'Cuatro detalles escondidos en la piedra. Solo sabes la zona: el punto exacto aparece al entrar en ella.',
    stops: cur, limit: null, par: null,
  });

  const views = resolve(city, snap, VIEWPOINTS, 'walk');
  const [v0, ...vRest] = views;
  const vt = timesFor(toPoints(views), 'walk');
  list.push({
    id: 'miradores', title: 'Carrera de miradores', tag: 'Contrarreloj', need: 'walk',
    brief: `A pie y corriendo (Mayús) por cuatro miradores del oeste del casco antiguo. Oro por debajo de ${fmtTime(vt.par)}.`,
    start: { x: v0.x, z: v0.z, faceX: vRest[0].x, faceZ: vRest[0].z }, stops: vRest, ...vt,
  });

  const ronda = resolve(city, snap, RONDA, 'drive');
  const [r0, ...rRest] = ronda;
  const rt = timesFor(toPoints(ronda), 'drive');
  list.push({
    id: 'ronda', title: 'La vuelta a la ronda', tag: 'Contrarreloj', need: 'drive',
    brief: `En coche, vuelta al casco antiguo por las rondas y la orilla del río. Oro por debajo de ${fmtTime(rt.par)}.`,
    start: { x: r0.x, z: r0.z, faceX: rRest[0].x, faceZ: rRest[0].z }, stops: rRest, ...rt,
  });

  list.push({
    id: 'taxi', title: 'Taxi turístico', tag: 'Taxi', need: 'drive', random: true,
    brief: 'Recoge a un turista en su hotel y llévalo a un monumento antes de que se le acabe la paciencia. Para el coche para que suba y baje.',
    stops: [], limit: null, par: null,
  });
  return list;
}

const HOTEL = new Set(['hotel', 'hostel', 'guest_house', 'apartment']);
const SIGHT = new Set(['monument', 'museum', 'church', 'attraction', 'castle', 'viewpoint', 'tower', 'ruins']);

/**
 * Un viaje de taxi cerca de (x, z): recogida en un alojamiento a 120–700 m y destino a 400–1400 m de ella.
 * `rand` devuelve [0, 1). Null si los datos no tienen candidatos.
 */
export function makeTaxi(city: City, snap: Snap, x: number, z: number, rand: () => number = Math.random): Mission | null {
  const dist = (a: [number, number], bx: number, bz: number) => Math.hypot(a[0] - bx, a[1] - bz);
  const pick = <T>(l: T[]) => l[Math.floor(rand() * l.length)];
  const hotels = city.landmarks.filter((l) => HOTEL.has(l.k ?? '') && dist(l.p, x, z) >= 120 && dist(l.p, x, z) <= 700);
  if (!hotels.length) return null;
  const from = pick(hotels);
  const sights = city.landmarks.filter((l) => SIGHT.has(l.k ?? '') && dist(l.p, from.p[0], from.p[1]) >= 400 && dist(l.p, from.p[0], from.p[1]) <= 1400);
  if (!sights.length) return null;
  const to = pick(sights);
  const at = (p: [number, number]) => snap('drive', p[0], p[1]) ?? p;
  const a = at(from.p), b = at(to.p);
  const t = timesFor([[x, z], a, b], 'drive', 8);
  return {
    id: 'taxi', title: 'Taxi turístico', tag: 'Taxi', need: 'drive', random: true,
    brief: `Recoge al cliente en ${from.n} y llévalo a ${to.n}.`,
    stops: [
      { name: from.n, x: a[0], z: a[1], r: 14, stop: true, info: 'El cliente sube. ¡Rápido, que tiene prisa!' },
      { name: to.n, x: b[0], z: b[1], r: 14, stop: true, info: 'El cliente baja contento.' },
    ],
    ...t,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Partida
// ---------------------------------------------------------------------------------------------------------

export type PlayMode = 'walk' | 'drive' | 'skate' | 'aerial';

export type MissionEvent =
  | { type: 'stop'; stop: Stop; done: number; total: number }
  | { type: 'won'; time: number; medal: Medal | null }
  | { type: 'lost'; reason: string };

export function medalFor(time: number, par: number | null): Medal | null {
  if (par == null) return null;
  if (time <= par) return 'oro';
  if (time <= par * 1.35) return 'plata';
  return 'bronce';
}

export function fmtTime(s: number) {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** Una partida de una misión: qué parada toca, el tiempo y si se ha ganado o perdido. */
export class MissionRun {
  elapsed = 0;
  state: 'running' | 'won' | 'lost' = 'running';
  /** Paradas que quedan (en orden, salvo `anyOrder`). */
  readonly left: Stop[];
  /** La parada a la que hay que ir ahora. */
  target: Stop | null;
  /** Se está en el modo equivocado (p. ej. en coche en una misión a pie): las paradas no cuentan. */
  wrongMode = false;
  /** Dentro de la zona de búsqueda de la parada actual. */
  inArea = false;
  /** Se llegó a la parada pero hay que parar el coche. */
  needsStop = false;
  distance = 0;

  constructor(readonly mission: Mission) {
    this.left = [...mission.stops];
    this.target = this.left[0] ?? null;
  }

  get total() { return this.mission.stops.length; }
  get done() { return this.total - this.left.length; }
  get timeLeft() { return this.mission.limit == null ? null : Math.max(0, this.mission.limit - this.elapsed); }

  update(dt: number, x: number, z: number, mode: PlayMode, speed = 0): MissionEvent[] {
    if (this.state !== 'running') return [];
    const ev: MissionEvent[] = [];
    // en la vista aérea el reloj se para (en las misiones con tiempo, entrar en ella las cancela: ver shortcut)
    if (mode === 'aerial') return ev;
    this.elapsed += dt;
    const m = this.mission;
    if (m.anyOrder && this.left.length > 1) {
      let best = this.left[0], bd = Infinity;
      for (const s of this.left) {
        const d = Math.hypot((s.zx ?? s.x) - x, (s.zz ?? s.z) - z);
        if (d < bd) { bd = d; best = s; }
      }
      this.target = best;
    }
    const t = this.target;
    this.wrongMode = m.need !== 'any' && m.need !== mode;
    if (t) {
      this.distance = Math.hypot(t.x - x, t.z - z);
      this.inArea = t.area != null && Math.hypot((t.zx ?? t.x) - x, (t.zz ?? t.z) - z) <= t.area;
      const reached = this.distance <= t.r && !this.wrongMode;
      this.needsStop = reached && !!t.stop && Math.abs(speed) > 3;
      if (reached && !this.needsStop) {
        this.left.splice(this.left.indexOf(t), 1);
        ev.push({ type: 'stop', stop: t, done: this.done, total: this.total });
        this.target = this.left[0] ?? null;
        this.inArea = this.needsStop = false;
        if (!this.target) {
          this.state = 'won';
          ev.push({ type: 'won', time: this.elapsed, medal: medalFor(this.elapsed, m.par) });
          return ev;
        }
        this.distance = Math.hypot(this.target.x - x, this.target.z - z);
      }
    }
    if (m.limit != null && this.elapsed >= m.limit) {
      this.state = 'lost';
      ev.push({ type: 'lost', reason: 'Se acabó el tiempo' });
    }
    return ev;
  }

  /** Se usó un atajo (vista aérea, saltar a un lugar): las misiones con tiempo se pierden. */
  shortcut(): MissionEvent[] {
    if (this.state !== 'running' || this.mission.limit == null) return [];
    this.state = 'lost';
    return [{ type: 'lost', reason: 'Has usado un atajo: en las contrarreloj no vale' }];
  }
}

// ---------------------------------------------------------------------------------------------------------
// Récords
// ---------------------------------------------------------------------------------------------------------

export interface MissionRecord { best: number; medal: Medal | null; done: number }
export type Records = { [id: string]: MissionRecord | undefined };

const MEDAL_RANK: Record<Medal, number> = { oro: 3, plata: 2, bronce: 1 };

/** Guarda el mejor tiempo y la mejor medalla. Devuelve si es un récord. */
export function addResult(records: Records, id: string, time: number, medal: Medal | null) {
  const old = records[id];
  const better = !old || time < old.best;
  const best = (a: Medal | null, b: Medal | null) => ((a ? MEDAL_RANK[a] : 0) >= (b ? MEDAL_RANK[b] : 0) ? a : b);
  records[id] = { best: old ? Math.min(old.best, time) : time, medal: best(old?.medal ?? null, medal), done: (old?.done ?? 0) + 1 };
  return better && !!old;
}

const KEY = 'salmantica.misiones.v1';

/** Récords guardados en el navegador. Si el almacenamiento está bloqueado, se juega igual sin guardar. */
export function loadRecords(storage: Pick<Storage, 'getItem'> | undefined): Records {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? '{}');
    const out: Records = {};
    if (raw && typeof raw === 'object') {
      for (const [id, r] of Object.entries(raw as { [k: string]: Partial<MissionRecord> })) {
        if (!/^[a-z-]{1,32}$/.test(id) || typeof r?.best !== 'number' || !Number.isFinite(r.best)) continue;
        const medal = r.medal === 'oro' || r.medal === 'plata' || r.medal === 'bronce' ? r.medal : null;
        out[id] = { best: r.best, medal, done: Math.max(0, Math.floor(Number(r.done) || 0)) };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveRecords(storage: Pick<Storage, 'setItem'> | undefined, records: Records) {
  try { storage?.setItem(KEY, JSON.stringify(records)); } catch {}
}
