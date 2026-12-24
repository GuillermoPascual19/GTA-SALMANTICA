/**
 * Rótulo de un negocio en una línea: `fondo tinta letra [extras]`, por ejemplo `#111 #fff n^ m#222 t#a33 b`.
 *
 * - fondo: color del panel, o `-` si las letras van sueltas sobre el muro (lo corriente en el casco histórico).
 * - tinta: color de las letras.
 * - letra: p palo seco, n palo seco muy gruesa, c condensada, s con remates, m manuscrita. Con `^`, en mayúsculas.
 *
 * - extras: `m#…` color de la carpintería del escaparate, `t#…` toldo de ese color, `b` banderola perpendicular al muro.
 *
 * Sin three.js: lo usan el juego y las herramientas de scripts/.
 */
export interface Rotulo { bg: string | null; ink: string; font: keyof typeof FONTS; caps: boolean; frame: string | null; awning: string | null; blade: boolean }

export const FONTS = {
  p: '600 {}px "Helvetica Neue", Arial, sans-serif',
  n: '900 {}px "Arial Black", "Helvetica Neue", Arial, sans-serif',
  c: '700 {}px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif',
  s: '700 {}px Georgia, "Times New Roman", serif',
  m: 'italic 600 {}px "Segoe Script", "Brush Script MT", "URW Chancery L", cursive',
} as const;

/** Clases de negocio: deciden el escaparate y el rótulo mientras nadie apunte el de verdad. */
export const KINDS = ['bar', 'cafe', 'comer', 'farmacia', 'banco', 'moda', 'pan', 'mercado', 'pelo', 'libros', 'estanco', 'loteria', 'hotel', 'oficina', 'tecno', 'regalo', 'salud', 'otro'] as const;
export type Kind = (typeof KINDS)[number];

export function parseRotulo(code: string): Rotulo {
  const m = /^(-|#[0-9a-f]{3}|#[0-9a-f]{6})\s+(#[0-9a-f]{3}|#[0-9a-f]{6})\s+([pncsm])(\^?)((?:\s+(?:[mt]#[0-9a-f]{3}|[mt]#[0-9a-f]{6}|b))*)$/i.exec(code.trim());
  if (!m) throw new Error(`Rótulo «${code}»: se esperaba «fondo tinta letra [m#marco] [t#toldo] [b]», p. ej. «#00703c #fff p» o «- #5a1f1a s^»`);
  const extra = (k: string) => new RegExp(`\\s${k}(#[0-9a-f]+)`, 'i').exec(m[5])?.[1] ?? null;
  return { bg: m[1] === '-' ? null : m[1], ink: m[2], font: m[3].toLowerCase() as keyof typeof FONTS, caps: m[4] === '^', frame: extra('m'), awning: extra('t'), blade: /\sb\b(?!\S)/i.test(m[5]) };
}

const DEFAULTS: Record<Kind, readonly string[]> = {
  bar: ['#2b1d14 #e9c46a s', '#1d1d1b #f3efe6 n^', '#5a1f1a #f5e6c8 s', '#22352b #efe3c2 p^'],
  cafe: ['#3b2a20 #f0dfc0 m', '#efe6d4 #4a2e1f s', '#24413c #f4ecd8 p'],
  comer: ['#6b1f1f #f7e7c6 s', '#1f1f1f #e8d9b5 s^', '#f1e8d6 #5a1f1a s', '#2f3f2c #f1e6c8 m'],
  farmacia: ['#f4f7f4 #0a7a3c n^', '#0a7a3c #ffffff p^'],
  banco: ['#12395f #ffffff p', '#e8e8e8 #1b3a5c p'],
  moda: ['#17171a #ffffff p^', '#f3f1ec #1c1c1c p^', '#efe9df #3a3230 s', '#2c2430 #f2e6ea m'],
  pan: ['#7a4a22 #fbeecb s', '#f3e4c4 #7a3f1c m', '#5b3418 #ffe9b8 p^'],
  mercado: ['#8e1f1f #ffffff n^', '#1f6b36 #ffffff p^', '#f4f1e6 #1f5b2e n'],
  pelo: ['#1c1c1f #f4f4f4 p', '#efe7ea #4a2b3a m', '#30343a #e7d9b8 c^'],
  libros: ['#23382f #efe2bd s', '#f0e8d6 #3a2a1c s', '#3a1f28 #f1e3c8 s'],
  estanco: ['#5b2d16 #f6c945 n^'],
  loteria: ['#0b4a9c #ffffff p^', '#f4c417 #0b3c86 n^'],
  hotel: ['#1d2b3a #e9d9a8 s^', '#3a2c22 #f0dfb8 s'],
  oficina: ['#f2f2f0 #1f3f5f p', '#1f3f5f #ffffff p', '#e9e6df #7a2320 p'],
  tecno: ['#16355c #ffffff p', '#f4f4f4 #c0261f n', '#1b1b1f #58c1e8 p'],
  regalo: ['#f1e6cc #7a2a1e m', '#6b2238 #f6e6c6 s', '#1f4a52 #f4ecd8 p'],
  salud: ['#f3f7f8 #1f6f86 p', '#1f6f86 #ffffff p'],
  otro: ['#2d3036 #f1ede2 p', '#ece6d8 #2b2b2b p', '#23422f #f3efe0 p^'],
};
/** Letras sueltas sobre la piedra: bronce, hierro y almagre, como piden las normas del casco. */
const ON_STONE = ['- #3a2a1c s', '- #26241f p^', '- #6b1f17 s^', '- #4a3420 p'];

/** Rótulo verosímil para un negocio sin apuntar. `r`: azar estable 0–1. */
export function defaultRotulo(kind: Kind, old: boolean, r: number): string {
  const loose = old && !['farmacia', 'estanco', 'loteria', 'banco', 'mercado'].includes(kind) && r < 0.45;
  const l = loose ? ON_STONE : DEFAULTS[kind];
  return l[Math.floor(r * 997) % l.length];
}
