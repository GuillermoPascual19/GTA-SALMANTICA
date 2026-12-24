/**
 * Configuración del juego leída de .env (ver .env.example).
 *
 * Seguridad: esta web es estática, así que todo lo que sale de aquí es público. Los valores se validan y se
 * acotan a rangos seguros: un .env mal escrito no puede romper el juego ni meter texto arbitrario en la página.
 */
const env = import.meta.env;

export const PLACES = ['plaza', 'catedral', 'huerto', 'puente'] as const;
export type PlaceKey = (typeof PLACES)[number];

function num(raw: string | undefined, fallback: number, min: number, max: number) {
  const n = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function bool(raw: string | undefined, fallback: boolean) {
  if (raw === undefined) return fallback;
  const v = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'si', 'sí', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
}

function oneOf<T extends string>(raw: string | undefined, allowed: readonly T[], fallback: T): T {
  const v = raw?.trim().toLowerCase();
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
}

export const CONFIG = Object.freeze({
  /** Lugar donde empieza la partida. */
  startPlace: oneOf(env.VITE_START_PLACE, PLACES, 'plaza'),
  /** Velocidad máxima del coche del jugador, en km/h. */
  carMaxKmh: num(env.VITE_CAR_MAX_KMH, 130, 20, 160),
  /** Velocidades a pie, en m/s. */
  walkSpeed: num(env.VITE_WALK_SPEED, 2.6, 1, 5),
  runSpeed: num(env.VITE_RUN_SPEED, 6.2, 3, 12),
  /** Permite coger un coche del tráfico con la tecla F. */
  carTakeover: bool(env.VITE_CAR_TAKEOVER, true),
  /** Muestra estadísticas en la consola. Desactivado por defecto en producción. */
  debug: bool(env.VITE_DEBUG, import.meta.env.DEV),
});

/** Número de la dirección (?nombre=valor) acotado a un rango; null si falta o no es un número. */
export function urlNumber(name: string, min: number, max: number, search = location.search): number | null {
  const raw = new URLSearchParams(search).get(name);
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}
