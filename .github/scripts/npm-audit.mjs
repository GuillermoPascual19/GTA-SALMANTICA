// npm audit con lista de excepciones: solo bloquea las vulnerabilidades NUEVAS.
//
// Las aceptadas a conciencia van en .github/npm-audit-allowlist.json, cada una con
// su motivo y una fecha de caducidad, para que ninguna excepción se quede para siempre.
//   - Vulnerabilidad moderada o peor que no está en la lista → falla.
//   - Excepción caducada → falla (hay que revisarla o renovarla).
//   - Vulnerabilidad baja, o excepción que ya no hace falta → solo aviso.
//
// Uso: node .github/scripts/npm-audit.mjs [ruta-allowlist]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };
export const BLOCKING = 'moderate';

/** Avisos únicos (GHSA) del informe JSON de `npm audit`. */
export function advisoriesOf(report) {
  const out = new Map();
  for (const [pkg, v] of Object.entries(report?.vulnerabilities ?? {})) {
    for (const via of v.via ?? []) {
      if (typeof via !== 'object') continue; // vulnerable solo por depender de otro paquete
      const id = via.url?.match(/GHSA-[\w-]+/)?.[0] ?? `npm-${via.source}`;
      if (!out.has(id)) out.set(id, { id, pkg: via.name ?? pkg, severity: via.severity ?? v.severity, title: via.title ?? '', url: via.url ?? '' });
    }
  }
  return [...out.values()];
}

/** Compara el informe con la lista de excepciones. `today` en formato AAAA-MM-DD. */
export function evaluate(report, allowlist, today) {
  const allowed = new Map((allowlist?.advisories ?? []).map((a) => [a.id, a]));
  const found = advisoriesOf(report);
  const errors = [];
  const warnings = [];
  for (const a of found) {
    const ok = allowed.get(a.id);
    const label = `${a.id} (${a.severity}) en ${a.pkg}: ${a.title}`;
    if (ok) {
      if (!ok.expires || ok.expires < today) errors.push(`excepción caducada o sin fecha: ${label}`);
    } else if (RANK[a.severity] >= RANK[BLOCKING]) {
      errors.push(`nueva: ${label} ${a.url}`);
    } else {
      warnings.push(`baja, no bloquea: ${label}`);
    }
  }
  const ids = new Set(found.map((a) => a.id));
  for (const a of allowed.values()) {
    if (!ids.has(a.id)) warnings.push(`la excepción ${a.id} ya no hace falta: quítala de la lista`);
  }
  return { found, errors, warnings };
}

function main() {
  const file = process.argv[2] ?? '.github/npm-audit-allowlist.json';
  const allowlist = JSON.parse(readFileSync(file, 'utf8'));
  // npm audit sale con código 1 si hay vulnerabilidades: nos interesa el JSON igualmente.
  let raw;
  try {
    raw = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', maxBuffer: 64e6 });
  } catch (e) {
    raw = e.stdout;
  }
  const report = JSON.parse(raw);
  if (report.error) throw new Error(`npm audit: ${report.error.summary ?? JSON.stringify(report.error)}`);
  const { found, errors, warnings } = evaluate(report, allowlist, new Date().toISOString().slice(0, 10));
  for (const w of warnings) console.log(`::warning title=npm audit::${w}`);
  for (const e of errors) console.log(`::error title=npm audit::${e}`);
  console.log(`${found.length} aviso(s) de seguridad, ${(allowlist.advisories ?? []).length} excepción(es), ${errors.length} bloqueante(s).`);
  if (errors.length) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
