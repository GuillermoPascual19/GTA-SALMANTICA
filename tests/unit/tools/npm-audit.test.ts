import { describe, expect, it } from 'vitest';
import { advisoriesOf, evaluate } from '../../../.github/scripts/npm-audit.mjs';

const vuln = (pkg: string, ghsa: string, severity: string) => ({
  [pkg]: {
    severity,
    via: [{ source: 1, name: pkg, title: `fallo en ${pkg}`, url: `https://github.com/advisories/${ghsa}`, severity }],
  },
});
const report = (...v: object[]) => ({ vulnerabilities: Object.assign({}, ...v) });
const TODAY = '2026-12-18';

describe('npm audit con lista de excepciones', () => {
  it('sin vulnerabilidades no hay nada que hacer', () => {
    expect(evaluate(report(), { advisories: [] }, TODAY)).toEqual({ found: [], errors: [], warnings: [] });
  });

  it('una vulnerabilidad moderada nueva bloquea', () => {
    const r = evaluate(report(vuln('a', 'GHSA-aaaa-bbbb-cccc', 'moderate')), { advisories: [] }, TODAY);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/nueva: GHSA-aaaa-bbbb-cccc/);
  });

  it('una baja nueva solo avisa', () => {
    const r = evaluate(report(vuln('a', 'GHSA-aaaa-bbbb-cccc', 'low')), { advisories: [] }, TODAY);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });

  it('una excepción vigente no bloquea; una caducada o sin fecha sí', () => {
    const rep = report(vuln('a', 'GHSA-aaaa-bbbb-cccc', 'high'));
    const entry = { id: 'GHSA-aaaa-bbbb-cccc', package: 'a', reason: 'solo en desarrollo' };
    expect(evaluate(rep, { advisories: [{ ...entry, expires: '2027-01-31' }] }, TODAY).errors).toEqual([]);
    expect(evaluate(rep, { advisories: [{ ...entry, expires: '2026-12-01' }] }, TODAY).errors[0]).toMatch(/caducada/);
    expect(evaluate(rep, { advisories: [entry] }, TODAY).errors[0]).toMatch(/caducada/);
  });

  it('avisa de las excepciones que ya no hacen falta', () => {
    const r = evaluate(report(), { advisories: [{ id: 'GHSA-zzzz-zzzz-zzzz', expires: '2027-01-01' }] }, TODAY);
    expect(r.warnings[0]).toMatch(/ya no hace falta/);
  });

  it('agrupa por aviso y no cuenta los paquetes vulnerables solo por dependencia', () => {
    const rep = report(vuln('a', 'GHSA-aaaa-bbbb-cccc', 'high'), { b: { severity: 'high', via: ['a'] } });
    expect(advisoriesOf(rep).map((a) => a.id)).toEqual(['GHSA-aaaa-bbbb-cccc']);
  });
});
