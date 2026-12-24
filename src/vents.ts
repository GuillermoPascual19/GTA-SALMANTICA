import type { Flat } from './types';

/**
 * Huellas del Catastro que no son edificios sino rejillas o respiraderos a ras de suelo (p. ej. los del
 * aparcamiento subterráneo de la avenida de Portugal, que el Catastro cuenta como plantas). Los puntos viven
 * en public/overrides/vents.json para añadir otros sitios sin tocar código.
 */
export interface VentRule {
  points: (readonly [number, number])[];
  /** Distancia máxima (m) de cada vértice de la huella al punto. */
  radius: number;
  /** Una huella más alta que esto es un edificio de verdad. */
  maxHeight: number;
}

const num = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Valida el JSON de respiraderos; si algo no cuadra devuelve null y no se sustituye ninguna huella. */
export function parseVents(raw: unknown): VentRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const { points, radius = 3.2, maxHeight = 8 } = raw as Record<string, unknown>;
  if (!Array.isArray(points) || !num(radius, 0.5, 20) || !num(maxHeight, 0, 30)) return null;
  const ok = points.every((p) => Array.isArray(p) && p.length === 2 && num(p[0], -1e5, 1e5) && num(p[1], -1e5, 1e5));
  if (!ok) return null;
  return { points: points.map(([x, z]) => [x, z] as const), radius, maxHeight };
}

/**
 * Devuelve el punto del respiradero si la huella es pequeña, baja, está entera dentro de su radio y
 * centrada en él. Se vincula a la huella y no al índice del Catastro, que cambia en cada importación.
 */
export function ventAt({ r, h }: { r: Flat; h: number }, rule: VentRule | null) {
  if (!rule || h > rule.maxHeight || r.length < 6) return undefined;
  for (const [x, z] of rule.points) {
    let cx = 0, cz = 0, inside = true;
    for (let i = 0; i < r.length; i += 2) {
      if (Math.hypot(r[i] - x, r[i + 1] - z) > rule.radius) { inside = false; break; }
      cx += r[i] - x;
      cz += r[i + 1] - z;
    }
    if (inside && (Math.hypot(cx, cz) * 2) / r.length < 0.6) return [x, z] as const;
  }
  return undefined;
}
