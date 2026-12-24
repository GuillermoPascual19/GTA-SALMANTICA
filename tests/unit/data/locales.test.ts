import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildLocales, kindOf, parseNote } from '../../../scripts/locales.mjs';
import { validateLocales } from '../../../scripts/check-city.mjs';
import { defaultRotulo, KINDS, parseRotulo } from '../../../src/build/rotulo';
import { assignLocales, fitShops, signText } from '../../../src/build/shops';
import { Frame } from '../../../src/build/frame';

const at = { lat: 40.96503, lon: -5.66405 };
const node = (id: number, tags: Record<string, string>, d = 0) => ({ type: 'node', id, lat: at.lat + d, lon: at.lon, tags });
const local = (n: string, x: number, z: number, st?: string) => ({ id: n, n, k: 'bar' as const, x, z, st });

describe('negocios', () => {
  it('clasifica los que tienen local a la calle y descarta el resto', () => {
    expect(kindOf({ shop: 'bakery' })).toBe('pan');
    expect(kindOf({ amenity: 'pharmacy' })).toBe('farmacia');
    expect(kindOf({ shop: 'algo_raro' })).toBe('otro');
    for (const t of [{ shop: 'vacant' }, { office: 'lawyer' }, { amenity: 'school' }, { shop: 'clothes', level: '1' }]) expect(kindOf(t)).toBeNull();
  });

  it('las notas mandan sobre OSM: corrigen, cierran y añaden', () => {
    const osm = [node(1, { name: 'Bar Uno', amenity: 'bar' }), node(2, { name: 'Cerrado', shop: 'gift' }, 0.001), node(3, { name: 'bar uno', amenity: 'bar' }, 0.0001)];
    const l = buildLocales(osm, { n1: 'El Uno | #111 #fff n^ | comer', n2: 'x', '+10,-5': 'Nuevo | - #333 s | regalo' });
    expect(l.map((q: { n: string }) => q.n)).toEqual(['El Uno', 'bar uno', 'Nuevo']);
    expect(l[0]).toMatchObject({ k: 'comer', s: '#111 #fff n^' });
    expect(buildLocales(osm, {}).map((q: { n: string }) => q.n)).toEqual(['Bar Uno', 'Cerrado']); // el repetido, una vez
    expect(() => parseNote('Bar | rojo')).toThrow(/Rótulo/);
    expect(() => parseNote('Bar | | panadería')).toThrow(/clase/);
  });

  it('lee los rótulos y los de por defecto son válidos', () => {
    expect(parseRotulo('- #5a1f1a s^ m#222 t#a33333 b')).toEqual({ bg: null, ink: '#5a1f1a', font: 's', caps: true, frame: '#222', awning: '#a33333', blade: true });
    expect(parseRotulo('#fff #111 p')).toMatchObject({ frame: null, awning: null, blade: false });
    for (const bad of ['', '#fff', '#ffff #000 p', '#fff #000 z', '#fff #000 p q#111']) expect(() => parseRotulo(bad)).toThrow();
    for (const k of KINDS) for (const r of [0, 0.3, 0.6, 0.99]) for (const old of [true, false]) expect(() => parseRotulo(defaultRotulo(k, old, r))).not.toThrow();
  });

  it('data/locales.json es válido', () => {
    const notes = JSON.parse(readFileSync('data/locales.json', 'utf8')) as Record<string, string>;
    for (const [id, n] of Object.entries(notes)) { expect(id).toMatch(/^([nwr]\d+|\+-?[\d.]+,-?[\d.]+)$/); expect(() => parseNote(n)).not.toThrow(); }
  });

  it('valida locales.json', () => {
    const meta = { attribution: 'OpenStreetMap' };
    expect(validateLocales({ meta, items: [local('A', 1, 2)] })).toEqual([]);
    expect(validateLocales({ meta, items: [{ ...local('A', 1, 2), s: 'azul' }] })).toHaveLength(1);
    expect(validateLocales({ items: null })).toHaveLength(2);
  });

  it('cada local va a su fachada: la de su edificio y su calle antes que la más cercana', () => {
    const front = (z: number, st: string, own: boolean) => ({ f: new Frame(0, z, 1, 0, 0, 10), u0: 0, u1: 10, owns: () => own, onStreet: (n: string) => n === st });
    const a = front(0, 'Calle A', true), b = front(7, 'Calle B', true);
    const { byFront, lost } = assignLocales([local('cerca', 4, 2), local('de B', 4, 2, 'Calle B'), local('lejos', 4, 80)], [a, b]);
    expect(byFront.get(a)?.map((p) => p.l.n)).toEqual(['cerca']);
    expect(byFront.get(b)?.map((p) => p.l.n)).toEqual(['de B']);
    expect(lost).toBe(1);
  });

  it('si el punto es el centro de un edificio grande, sale por la fachada de su calle y no por la de un vecino', () => {
    const front = (z: number, st: string, own: boolean) => ({ f: new Frame(0, z, 1, 0, 0, 10), u0: 0, u1: 10, owns: () => own, onStreet: (n: string) => n === st });
    const vecino = front(-10, 'Calle Toro', false), lateral = front(12, 'Otra', true), suya = front(25, 'Calle Toro', true);
    const { byFront } = assignLocales([local('Zara', 5, 0, 'Calle Toro')], [vecino, lateral, suya]);
    expect(byFront.get(suya)?.[0].l.n).toBe('Zara');
  });

  it('los reparte en orden, respeta el portal y ocupa los escaparates libres', () => {
    const uc = (i: number) => 9 - i * 2, put = (...u: number[]) => u.map((v, i) => ({ l: local(`${i}`, 0, 0), u: v }));
    const one = fitShops(put(9), 'ccpcc', uc);
    expect(one).toMatchObject([{ at: 0, i0: 0, i1: 1 }]);
    const two = fitShops(put(5, 4.8), 'ccpcc', uc);
    expect(two.map((s) => s.at)).toEqual([1, 3]);
    expect(fitShops(put(1, 2, 3), 'cc', uc)).toHaveLength(2);
    expect(fitShops([], 'cc', uc)).toEqual([]);
  });

  it('acorta los nombres largos', () => {
    expect(signText('Bar «Pepe» (antiguo), S.L.')).toBe('Bar Pepe');
    expect(signText('x'.repeat(60))).toHaveLength(34);
  });
});
