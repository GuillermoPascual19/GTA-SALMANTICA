import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { LIMITS, validateCity, validateTerrain } from '../../../scripts/check-city.mjs';
import fixture from '../../fixtures/city.json';

const relaxed = { ...LIMITS, minRoads: 100, minBuildings: 100 };
const clone = () => structuredClone(fixture);

describe('validateCity (scripts/check-city.mjs)', () => {
  it('acepta la ciudad de prueba', () => {
    expect(validateCity(clone(), relaxed)).toEqual({ errors: [], warnings: [] });
  });

  it('exige un mínimo de calles y edificios', () => {
    const { errors } = validateCity(clone(), LIMITS);
    expect(errors.join('\n')).toMatch(/calles/);
    expect(errors.join('\n')).toMatch(/edificios/);
  });

  it('detecta coordenadas NaN, impares o fuera de rango', () => {
    const c = clone();
    c.roads[0].p = [0, NaN, 1, 1];
    c.roads[1].p = [0, 0, 1];
    c.buildings[0].r = [0, 0, 1e9, 0, 1, 1];
    const { errors } = validateCity(c, relaxed);
    expect(errors).toHaveLength(3);
  });

  it('valida el año y el uso del Catastro', () => {
    const b = { r: [0, 0, 5, 0, 5, 5], h: 7 };
    const cat = (o: object) => ({ meta: { attribution: 'Dirección General del Catastro' }, buildings: [{ ...b, ...o }] });
    expect(validateCity(clone(), relaxed, cat({ y: 1968, u: 'r' })).errors).toEqual([]);
    expect(validateCity(clone(), relaxed, cat({ y: 68, u: 'x' })).errors).toHaveLength(2);
  });

  it('detecta sentidos, anchos y alturas incoherentes', () => {
    const c = clone() as unknown as { roads: Record<string, unknown>[]; buildings: Record<string, unknown>[] };
    c.roads[0].o = 2;
    c.roads[1].w = 0;
    c.buildings[0].h = 500;
    c.buildings[1].m = 50;
    expect(validateCity(c, relaxed).errors).toHaveLength(4);
  });

  it('valida la altura de tablero medida (dk) si viene', () => {
    const c = clone() as unknown as { roads: Record<string, unknown>[] };
    c.roads[0].dk = [-25.1, -21, -24];
    expect(validateCity(c, relaxed).errors).toHaveLength(0);
    c.roads[0].dk = [NaN, 3];
    c.roads[1].dk = [1];
    expect(validateCity(c, relaxed).errors).toHaveLength(2);
  });

  it('exige la atribución a OpenStreetMap', () => {
    const c = clone();
    c.meta.attribution = '';
    expect(validateCity(c, relaxed).errors[0]).toMatch(/OpenStreetMap/);
  });

  it('avisa (sin fallar) si falta un lugar de los atajos', () => {
    const c = clone();
    c.plazas = [];
    const r = validateCity(c, relaxed);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join()).toMatch(/plaza mayor/);
  });

  it('cuenta y valida los edificios de catastro.json', () => {
    const c = clone();
    const n = c.buildings.length;
    const limits = { ...relaxed, minBuildings: n + 2 };
    const part = { r: [0, 0, 10, 0, 10, 10], h: 9 };
    const cat = { meta: { attribution: 'Dirección General del Catastro' }, buildings: [part, { ...part }] };
    expect(validateCity(clone(), limits).errors.join()).toMatch(/edificios/);
    expect(validateCity(c, limits, cat).errors).toEqual([]);
    cat.buildings[1] = { r: [0, 0, 1], h: 0 };
    expect(validateCity(c, limits, cat).errors).toHaveLength(2);
    expect(validateCity(c, limits, { meta: {}, buildings: [] }).errors[0]).toMatch(/Catastro/);
  });

  it('rechaza estructuras rotas sin lanzar excepciones', () => {
    expect(validateCity(null).errors).toHaveLength(1);
    expect(validateCity({ meta: {} }).errors.length).toBeGreaterThan(0);
  });

  it('la línea de comandos devuelve código 1 si hay errores', () => {
    const run = (...args: string[]) => execFileSync('node', ['scripts/check-city.mjs', 'tests/fixtures/city.json', ...args], { encoding: 'utf8' });
    expect(run('--min-roads=100', '--min-buildings=100')).toMatch(/correcto/);
    expect(() => run()).toThrow();
  });
});

describe('validateTerrain (scripts/check-city.mjs)', () => {
  const grid = (vals: number[], n: number) => ({
    meta: { attribution: 'Relieve: MDT05 © Instituto Geográfico Nacional' },
    origin: [-10, -10], step: 10, n,
    h: Buffer.from(new Int16Array(vals).buffer).toString('base64'),
  });
  it('acepta una rejilla correcta', () => {
    expect(validateTerrain(grid([0, 10, 20, 0, 0, 0, -50, 0, 5], 3))).toEqual([]);
  });
  it('detecta tamaño, atribución y desniveles imposibles', () => {
    expect(validateTerrain(grid([0, 1, 2], 3))[0]).toMatch(/bytes/);
    expect(validateTerrain({ ...grid([0, 0, 0, 0], 2), meta: { attribution: 'x' } })[0]).toMatch(/IGN/);
    expect(validateTerrain(grid([0, 0, 0, 0, 0, 0, 0, 0, 9000], 3))[0]).toMatch(/desnivel/);
  });
});
