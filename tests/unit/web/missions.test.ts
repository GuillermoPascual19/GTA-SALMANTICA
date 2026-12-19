import { describe, expect, it } from 'vitest';
import {
  addResult, buildMissions, fmtTime, loadRecords, makeTaxi, medalFor, MissionRun, placeOf, saveRecords, timesFor,
  type Mission, type Records, type Snap,
} from '../../../src/missions';
import type { City } from '../../../src/types';

const city = (over: Partial<City> = {}): City => ({
  meta: { name: 't', center: { lat: 0, lon: 0 }, halfSize: 1100, generated: '', osmTimestamp: null, attribution: '' },
  roads: [], plazas: [], buildings: [], water: [], rivers: [], green: [], places: [], landmarks: [], ...over,
});
const noSnap: Snap = () => null;

const mission = (over: Partial<Mission> = {}): Mission => ({
  id: 'm', title: 'M', tag: 'Ruta', need: 'any', brief: '', limit: null, par: null,
  stops: [{ name: 'A', x: 100, z: 0, r: 5 }, { name: 'B', x: 100, z: 100, r: 5 }],
  ...over,
});

describe('placeOf', () => {
  it('prefiere los monumentos y, si no, usa plazas, parques, edificios y calles', () => {
    const c = city({
      landmarks: [{ n: 'Catedral Nueva', p: [5, 6] }],
      plazas: [{ n: 'Plaza Mayor', r: [0, 0, 10, 0, 10, 10, 0, 10], holes: [] }],
      roads: [{ id: 1, n: 'Gran Vía', k: 'secondary', w: 8, o: 0, b: 0, tu: 0, l: 0, p: [0, 0, 50, 0, 100, 0] }],
    });
    expect(placeOf(c, /catedral/i)).toEqual([5, 6]);
    expect(placeOf(c, /plaza mayor/i)).toEqual([5, 5]);
    // de una calle, un punto de su trazado (cerca del centro), no el centroide en el aire
    expect(placeOf(c, /gran vía/i)).toEqual([50, 0]);
    expect(placeOf(c, /no existe/i)).toBeNull();
  });
});

describe('buildMissions', () => {
  it('coloca todas las misiones aunque falten nombres (usa la posición aproximada)', () => {
    const list = buildMissions(city(), noSnap);
    expect(list.map((m) => m.id)).toEqual(['imprescindibles', 'curiosidades', 'miradores', 'ronda', 'taxi']);
    for (const m of list) for (const s of m.stops) expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
    const ronda = list.find((m) => m.id === 'ronda')!;
    expect(ronda.start).toBeDefined();
    expect(ronda.limit).toBeGreaterThan(ronda.par!);
  });

  it('lleva las paradas a un sitio alcanzable con el snap del juego', () => {
    const snap: Snap = (kind, x, z) => (kind === 'drive' ? [x + 1, z] : [x, z + 1]);
    const c = city({ landmarks: [{ n: 'Plaza Mayor', p: [0, 0] }] });
    const tour = buildMissions(c, snap)[0];
    expect([tour.stops[0].x, tour.stops[0].z]).toEqual([0, 1]);
  });

  it('en la búsqueda la zona contiene el punto pero no está centrada en él', () => {
    const cur = buildMissions(city(), noSnap).find((m) => m.id === 'curiosidades')!;
    for (const s of cur.stops) {
      const d = Math.hypot(s.x - s.zx!, s.z - s.zz!);
      expect(d).toBeGreaterThan(1);
      expect(d).toBeLessThan(s.area!);
    }
  });
});

describe('MissionRun', () => {
  it('cuenta las paradas en orden y termina', () => {
    const run = new MissionRun(mission());
    expect(run.update(1, 100, 100, 'walk')).toEqual([]); // B antes que A no cuenta
    const ev = run.update(1, 100, 2, 'walk');
    expect(ev).toMatchObject([{ type: 'stop', done: 1, total: 2 }]);
    expect(run.target?.name).toBe('B');
    const end = run.update(1, 101, 99, 'walk');
    expect(end.map((e) => e.type)).toEqual(['stop', 'won']);
    expect(run.state).toBe('won');
    expect(run.update(1, 0, 0, 'walk')).toEqual([]);
  });

  it('en cualquier orden, cuenta la parada más cercana', () => {
    const run = new MissionRun(mission({ anyOrder: true }));
    expect(run.update(1, 100, 100, 'walk')).toMatchObject([{ type: 'stop', stop: { name: 'B' } }]);
  });

  it('en el modo equivocado las paradas no cuentan', () => {
    const run = new MissionRun(mission({ need: 'walk' }));
    expect(run.update(1, 100, 0, 'drive')).toEqual([]);
    expect(run.wrongMode).toBe(true);
    expect(run.update(1, 100, 0, 'walk')).toHaveLength(1);
  });

  it('hay que parar el coche en las paradas de taxi', () => {
    const m = mission({ need: 'drive', stops: [{ name: 'Hotel', x: 0, z: 0, r: 10, stop: true }, { name: 'X', x: 500, z: 0, r: 10 }] });
    const run = new MissionRun(m);
    expect(run.update(0.1, 0, 0, 'drive', 12)).toEqual([]);
    expect(run.needsStop).toBe(true);
    expect(run.update(0.1, 0, 0, 'drive', -1)).toHaveLength(1);
  });

  it('se pierde al acabarse el tiempo, y el reloj se para en la vista aérea', () => {
    const run = new MissionRun(mission({ limit: 10, par: 5 }));
    run.update(100, 0, 0, 'aerial');
    expect(run.elapsed).toBe(0);
    run.update(9, 0, 0, 'walk');
    expect(run.timeLeft).toBe(1);
    expect(run.update(1, 0, 0, 'walk')).toMatchObject([{ type: 'lost' }]);
  });

  it('los atajos solo cancelan las misiones con tiempo', () => {
    expect(new MissionRun(mission()).shortcut()).toEqual([]);
    const timed = new MissionRun(mission({ limit: 60, par: 30 }));
    expect(timed.shortcut()).toMatchObject([{ type: 'lost' }]);
    expect(timed.state).toBe('lost');
  });

  it('marca si se está dentro de la zona de búsqueda', () => {
    const run = new MissionRun(mission({ stops: [{ name: 'Rana', x: 0, z: 0, r: 5, area: 30, zx: 10, zz: 0 }] }));
    run.update(0.1, 60, 0, 'walk');
    expect(run.inArea).toBe(false);
    run.update(0.1, 20, 0, 'walk');
    expect(run.inArea).toBe(true);
  });
});

describe('tiempos, medallas y récords', () => {
  it('el límite siempre deja margen sobre el oro', () => {
    const t = timesFor([[0, 0], [1000, 0]], 'drive');
    expect(t.par % 5).toBe(0);
    expect(t.limit).toBeGreaterThan(t.par * 1.35); // la plata cabe en el límite
  });

  it('medallas según el tiempo del oro', () => {
    expect(medalFor(50, 60)).toBe('oro');
    expect(medalFor(80, 60)).toBe('plata');
    expect(medalFor(100, 60)).toBe('bronce');
    expect(medalFor(100, null)).toBeNull();
    expect(fmtTime(125.7)).toBe('2:05');
  });

  it('guarda el mejor tiempo y la mejor medalla', () => {
    const r: Records = {};
    expect(addResult(r, 'a', 100, 'plata')).toBe(false); // la primera vez no es «récord»
    expect(addResult(r, 'a', 120, 'oro')).toBe(false);
    expect(r.a).toEqual({ best: 100, medal: 'oro', done: 2 });
    expect(addResult(r, 'a', 90, 'bronce')).toBe(true);
    expect(r.a).toEqual({ best: 90, medal: 'oro', done: 3 });
  });

  it('lee los récords del navegador ignorando datos manipulados o rotos', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveRecords(storage, { ronda: { best: 200, medal: 'plata', done: 1 } });
    expect(loadRecords(storage)).toEqual({ ronda: { best: 200, medal: 'plata', done: 1 } });
    mem.set('salmantica.misiones.v1', JSON.stringify({ '<img>': { best: 1 }, x: { best: 'a' }, ok: { best: 3, medal: 'diamante' } }));
    expect(loadRecords(storage)).toEqual({ ok: { best: 3, medal: null, done: 0 } });
    mem.set('salmantica.misiones.v1', '{roto');
    expect(loadRecords(storage)).toEqual({});
    expect(loadRecords(undefined)).toEqual({});
  });
});

describe('makeTaxi', () => {
  const c = city({
    landmarks: [
      { n: 'Hotel Cerca', p: [300, 0], k: 'hotel' },
      { n: 'Hotel Pegado', p: [10, 0], k: 'hotel' },
      { n: 'Catedral', p: [300, 800], k: 'monument' },
      { n: 'Museo Pegado', p: [350, 0], k: 'museum' },
    ],
  });

  it('recoge en un alojamiento cercano y lleva a un monumento lejos de él', () => {
    const m = makeTaxi(c, noSnap, 0, 0, () => 0)!;
    expect(m.stops.map((s) => s.name)).toEqual(['Hotel Cerca', 'Catedral']);
    expect(m.stops.every((s) => s.stop)).toBe(true);
    expect(m.limit).toBeGreaterThan(m.par!);
  });

  it('devuelve null si no hay candidatos', () => {
    expect(makeTaxi(city(), noSnap, 0, 0)).toBeNull();
  });
});
