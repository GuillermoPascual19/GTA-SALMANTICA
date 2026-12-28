import { describe, expect, it } from 'vitest';
import { Builder } from '../../../src/build/builder';
import { arcadeWall, archPoints, archRise, box, Frame, lathe, panel } from '../../../src/build/frame';
import { LANDMARKS, propAt } from '../../../src/build/landmarks';
import { buildPlazaMayor, isPlazaMayorWing, plazaMayorBands } from '../../../src/build/plazaMayor';
import { floorPlan } from '../../../src/build/facade';
import { expand, parseFicha } from '../../../src/build/ficha';
import { defaultFicha } from '../../../src/build/looks';
import { plateresque, motifs, roofTerrace } from '../../../src/build/kit';
import { hipRoof, orientedBox, shapedRoof } from '../../../src/build/roofs';
import { shorten } from '../../../src/build/signs';
import { Site, type Paints, type Solid } from '../../../src/build/site';
import { styleOf } from '../../../src/build/styles';
import type { Building, Road } from '../../../src/types';

const paints = (): Paints => ({
  stone: new Builder(), trim: new Builder(), carved: new Builder(), plain: new Builder(), plaster: new Builder(), brick: new Builder(), tiles: new Builder(), roof: new Builder(),
});
const building = (o: Partial<Building> = {}): Building => ({ r: [0, 0, 10, 0, 10, 10, 0, 10], holes: [], h: 10, m: 0, c: null, ...o });
const solid = (r: number[], o: Partial<Solid> = {}): Solid => ({ bd: building({ r }), name: '', outer: r, holes: [], g0: 0, y0: 0, eave: 10, top: 10, ...o });
const at = (b: Builder) => [...b.pos.data.subarray(0, b.pos.length)];
const ys = (b: Builder) => at(b).filter((_, i) => i % 3 === 1);
/** La cara de cada triángulo (por el orden de sus vértices) coincide con su normal: si no, no se vería. */
const wellWound = (b: Builder) => {
  for (let t = 0; t < b.pos.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = b.pos.data.slice(t, t + 9);
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const dot = (uy * vz - uz * vy) * b.nor.data[(t / 9) * 12] + (uz * vx - ux * vz) * b.nor.data[(t / 9) * 12 + 1] + (ux * vy - uy * vx) * b.nor.data[(t / 9) * 12 + 2];
    if (dot < -1e-6) return false;
  }
  return true;
};

describe('marco de fachada', () => {
  it('la normal de un lado mira hacia fuera del edificio', () => {
    const f = Frame.ofEdge([0, 0, 10, 0, 10, 10, 0, 10], 0, 2);
    expect(f.len).toBe(10);
    expect([f.nx, f.nz]).toEqual([0, -1]);
    expect(f.pt(3, 1, 2)).toEqual([3, 3, -2]);
  });

  it('los costados de un saliente miran cada uno hacia su lado', () => {
    const f = new Frame(0, 0, 1, 0, 0, 10);
    expect(f.side(0, false, 0, 1).nx).toBeCloseTo(-1);
    expect(f.side(10, true, 0, 1).nx).toBeCloseTo(1);
  });

  it('las piezas salen con todas sus caras hacia fuera', () => {
    const b = new Builder(), f = new Frame(1, 2, 0.6, 0.8, 0, 12);
    panel(b, f, 0, 3, 0, 2, 0, '#fff');
    box(b, f, 0, 1, 1, 2, 0, 0.5, '#fff', true);
    arcadeWall(b, f, 0, 12, 0, 5, 3, { pier: 1, spring: 2.5, d0: -0.5, d1: 0, color: '#fff' });
    lathe(b, 0, 0, 0, [[0, 0], [1, 1], [0, 2]], 8, '#fff');
    expect(b.pos.length).toBeGreaterThan(0);
    expect(wellWound(b)).toBe(true);
    expect(at(b).every(Number.isFinite)).toBe(true);
  });
});

describe('arcos', () => {
  it.each(['round', 'pointed', 'segment'] as const)('%s: arranca en las impostas y sube lo que dice archRise', (kind) => {
    const p = archPoints(kind, 4);
    expect(p[0][0]).toBeCloseTo(-2);
    expect(p[p.length - 1][0]).toBeCloseTo(2);
    expect(Math.max(...p.map(([, v]) => v))).toBeCloseTo(archRise(kind, 4), 1);
  });
});

describe('cubiertas', () => {
  const rect = [0, 0, 20, 0, 20, 8, 0, 8];
  it('caja orientada: eje largo y semilados', () => {
    const o = orientedBox(rect);
    expect(o.hl).toBeCloseTo(10);
    expect(o.hw).toBeCloseTo(4);
    expect(Math.abs(o.ux)).toBeCloseTo(1);
  });

  it.each(['gabled', 'hipped', 'pyramidal', 'dome', 'round', 'skillion', 'onion', 'gambrel'])('%s sube exactamente lo pedido', (shape) => {
    const b = new Builder(2), w = new Builder();
    expect(shapedRoof(b, w, shape, rect, [], 10, 2, '#fff', '#fff')).toBe(true);
    expect(Math.min(...ys(b))).toBeCloseTo(10);
    expect(Math.max(...ys(b))).toBeCloseTo(12);
    expect(wellWound(b) && wellWound(w)).toBe(true);
  });

  it('a dos aguas cierra los hastiales', () => {
    const w = new Builder();
    shapedRoof(new Builder(2), w, 'gabled', rect, [], 10, 3, '#fff', '#fff');
    expect(Math.max(...ys(w))).toBeCloseTo(13);
  });

  it('plana o desconocida: decide quien llama', () => {
    const b = new Builder();
    expect(shapedRoof(b, b, 'flat', rect, [], 0, 2, '#fff', '#fff')).toBe(false);
    expect(shapedRoof(b, b, undefined, rect, [], 0, 2, '#fff', '#fff')).toBe(false);
    expect(b.empty).toBe(true);
  });

  it('una huella demasiado estrecha no admite cuatro aguas', () => {
    expect(hipRoof(new Builder(2), [0, 0, 30, 0, 30, 1, 0, 1], [], 0, '#fff')).toBe(false);
  });
});

describe('estilos y recetas', () => {
  it.each([
    ['Catedral Nueva', null, 'gothic'], ['Iglesia de San Marcos', 'church', 'church'], ['Convento de Santa Clara', null, 'convent'],
    ['Palacio de Monterrey', null, 'palace'], ['Mercado Central de Abastos', 'retail', 'market'], ['Casa Lis', 'civic', 'civic'],
    ['El Corte Inglés', 'retail', null], ['Pabellón Deportivo', 'sports_hall', null],
  ])('%s', (n, t, style) => expect(styleOf(building({ n, t }))).toBe(style));

  it('la iglesia de un convento se distingue por su altura', () => {
    expect(styleOf(building({ n: 'Convento de San Esteban', h: 32 }))).toBe('gothic');
    expect(styleOf(building({ n: 'Convento de San Esteban', h: 14 }))).toBe('convent');
  });

  it('una parte de un bloque de pisos no es un monumento', () => {
    expect(styleOf(building({ part: 1, t: 'apartments' }))).toBeNull();
    expect(styleOf(building({ part: 1, of: 'La Clerecía' }))).toBe('church');
  });

  it('cada edificio tiene una sola receta', () => {
    for (const n of ['Casa de las Conchas', 'Catedral Nueva', 'Convento de San Esteban', 'Casa Lis', 'Escuelas Menores']) {
      expect(LANDMARKS.filter((l) => l.of.test(n))).toHaveLength(1);
    }
  });
});

describe('contexto de fachadas', () => {
  const road: Road = { id: 1, n: 'Calle', k: 'pedestrian', w: 5, o: 0, b: 0, tu: 0, l: 0, p: [-50, -6, 50, -6] };
  const a = solid([0, 0, 10, 0, 10, 10, 0, 10], { name: 'Palacio' });
  const b = solid([10, 0, 20, 0, 20, 10, 10, 10], { eave: 6 });
  const site = new Site([a, b], [road], paints());

  it('la medianera se ve solo por encima del vecino', () => {
    const faces = site.faces(a);
    expect(faces).toHaveLength(4);
    expect(faces.find((f) => f.f.nx > 0.9)!.from).toBe(6);
    // el vecino bajo queda tapado del todo por ese lado
    expect(site.faces(b)).toHaveLength(3);
  });

  it('la fachada principal es la que da a la calle', () => {
    const m = site.mainFacade([a])!;
    expect(m.f.nz).toBeCloseTo(-1);
    expect(m.f.len).toBeCloseTo(10);
    expect(m.h).toBeCloseTo(10);
  });

  it('une los paños en que el Catastro parte una fachada', () => {
    const c = solid([10, 0.3, 20, 0.3, 20, 10, 10, 10]);
    const f = new Site([a, c], [road], paints()).facadeToward([a, c], 10, -30)!;
    expect(f.f.len).toBeCloseTo(20, 0);
  });
});

describe('Plaza Mayor', () => {
  it('88 arcos con pilares sólidos y soportales por los que se pasa', () => {
    const p = paints(), walls: { ax: number; az: number; bx: number; bz: number }[] = [];
    buildPlazaMayor(p, walls);
    expect(walls).toHaveLength(4 * (4 * 23 + 4 + 22)); // pilares, farolas y mesas de terraza
    // ningún muro más largo que un pilar: entre arco y arco hay paso
    expect(Math.max(...walls.map((w) => Math.hypot(w.bx - w.ax, w.bz - w.az)))).toBeLessThan(2.5);
    expect(at(p.stone).every(Number.isFinite)).toBe(true);
    expect(wellWound(p.stone)).toBe(true);
  });

  it('los recuadros del suelo caen dentro de la plaza, uno dentro de otro', () => {
    const reach = plazaMayorBands().map((q) => Math.max(...q.r.map(Math.abs)));
    expect(reach[0]).toBeLessThan(45);
    expect(reach).toEqual([...reach].sort((a, b) => b - a));
  });

  it('solo sustituye las crujías voladas', () => {
    expect(isPlazaMayorWing(building({ part: 1, m: 3.3, h: 14.2 }))).toBe(true);
    expect(isPlazaMayorWing(building({ part: 1, m: 0, h: 14.2 }))).toBe(false);
    expect(isPlazaMayorWing(building({ part: 1, m: 3.3, h: 14.2, r: [500, 0, 510, 0, 510, 10] }))).toBe(false);
  });
});

describe('aspecto de los edificios sin ficha', () => {
  const sample = (o: Partial<Building>, old = false) => Array.from({ length: 400 }, (_, i) => defaultFicha(building({ h: 20, ...o }), old, i));
  const terrace = (x: ReturnType<typeof defaultFicha>) => x.floors.some((f) => /[tT]/.test(f));

  it('en el ensanche de los sesenta manda el ladrillo y hay terrazas', () => {
    const l = sample({ y: 1968, u: 'r' });
    expect(l.filter((x) => /[rmb]/.test(x.wall)).length / 400).toBeGreaterThan(0.6);
    expect(l.filter(terrace).length / 400).toBeGreaterThan(0.4);
  });

  it('las terrazas no salen en el casco, edificios públicos, naves ni casas bajas', () => {
    expect(sample({ y: 1900 }, true).some(terrace)).toBe(false);
    for (const o of [{ u: 'p' as const, y: 1970 }, { u: 'i' as const, y: 1970 }, { h: 7, y: 1970 }]) expect(sample(o).some(terrace)).toBe(false);
  });

  it('es estable: el mismo edificio sale siempre igual', () => {
    expect(defaultFicha(building({ y: 1985 }), false, 42)).toEqual(defaultFicha(building({ y: 1985 }), false, 42));
  });
});

describe('fichas de fachada', () => {
  it('lee muro, vanos por planta, ático, bajo y extras', () => {
    expect(parseFicha('o 3b/2(vb)^6a cpc:p #m -r')).toEqual({
      wall: 'o', floors: ['bbb', 'vbvb'], attic: 'aaaaaa', ground: 'cpc', groundWall: 'p', joinery: 'm', surrounds: false,
    });
    expect(expand('12v')).toHaveLength(12);
  });

  it('dice qué está mal', () => {
    for (const [code, why] of [['k 3v c', 'muro'], ['p 3x c', 'vanos'], ['p 3v', 'faltan'], ['p v z', 'bajo'], ['p v c #z', 'extra'], ['p 0v c', 'vanos']]) expect(() => parseFicha(code)).toThrow(why);
  });

  it('las plantas del Catastro mandan salvo que no casen con la altura medida', () => {
    expect(floorPlan(4.2 + 3 * 3.2, 4, 'cpc').n).toBe(3);
    expect(floorPlan(20, 3, 'cpc').n).toBe(5);
    expect(floorPlan(3.5, 1, 'v').n).toBe(0);
  });
});

it('el tapiz plateresco no se sale de su ancho ni vuela más de 80 cm', () => {
  const p = paints(), f = new Frame(0, 0, 1, 0, 0, 12);
  plateresque(p, f, 1, 11, 6, 18, '#fff', motifs(5, 3));
  for (const b of [p.trim, p.carved]) for (let i = 0; i < b.pos.length; i += 3) {
    expect(b.pos.data[i]).toBeGreaterThan(0.5);
    expect(b.pos.data[i]).toBeLessThan(11.5);
    expect(-b.pos.data[i + 2]).toBeLessThan(0.8);
  }
});

it('nombres cortos para los rótulos', () => {
  expect(shorten('Universidad de Salamanca. Escuelas Mayores')).toBe('Universidad de Salamanca');
  expect(shorten('Domus Artium 2002 (DA2)')).toBe('Domus Artium 2002');
  expect(shorten('x'.repeat(80)).length).toBeLessThanOrEqual(44);
});

it('el crucero conserva cuatro gradas y remates a ambos lados del fuste', () => {
  const p = paints();
  propAt(p, 'rollo', 0, 0, 0, 1);
  const a = at(p.stone);
  expect(a.every(Number.isFinite)).toBe(true);
  for (const h of [0.22, 0.44, 0.66, 0.88]) expect(ys(p.stone)).toContain(Math.fround(h));
  const arms = a.filter((_, i) => i % 3 === 0 && a[i + 1] > 5.9);
  expect(Math.min(...arms)).toBeLessThan(-0.65);
  expect(Math.max(...arms)).toBeGreaterThan(0.65);
});

it('apoya la barandilla y la caseta en la cota de la terraza, detrás del frente', () => {
  const b = new Builder();
  roofTerrace(b, new Frame(0, 0, 1, 0, 4, 9), [2, 6, 1, 2.4]);
  expect(Math.min(...ys(b))).toBeCloseTo(4);
  expect(Math.max(...ys(b))).toBeCloseTo(6.6);
  expect(Math.min(...at(b).filter((_, i) => i % 3 === 2))).toBeGreaterThanOrEqual(0);
  expect(wellWound(b)).toBe(true);
});
