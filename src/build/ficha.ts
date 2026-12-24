/**
 * Ficha de fachada: lo que se ve de un edificio corriente, en una línea. Se guarda en data/fichas.json por referencia
 * catastral y la dibuja facade.ts. Formato: `muro vanos bajo [extras]`, por ejemplo `o 3b/3v^6a cpc:p #m`.
 *
 * - muro: una letra de WALLS.
 * - vanos: plantas desde la primera hacia arriba, separadas por `/`; la última se repite. Tras `^`, el ático.
 *   Un carácter por vano, de izquierda a derecha: v ventana, V ventana ancha, a ventana en arco, q ventanuco,
 *   b balcón, B balcón corrido, t terraza de obra, T terraza con barandilla, m mirador acristalado, g cristalera,
 *   `.` macizo. Un número repite lo siguiente: `4v`, `2(vb)`.
 * - bajo: c comercio, C comercio en arco, p portal, P portal en arco, v ventana con reja, g garaje, s soportal, `.`.
 *   Tras `:`, el muro del bajo si es distinto.
 * - extras: `#b|m|v|n` carpintería blanca, de madera, verde u oscura; `+r` / `-r` con o sin recercados.
 */
export const WALLS = {
  p: { mat: 'stone', colors: ['#dfc6a2', '#d8bc98', '#e4cfae', '#d3b48e'] }, // arenisca de Villamayor
  P: { mat: 'stone', colors: ['#efe7d6', '#e9dfca', '#f1ebdd'] }, // arenisca clara o chapado
  g: { mat: 'stone', colors: ['#bdb9b2', '#c6c2ba', '#b3afa8'] }, // granito
  r: { mat: 'brick', colors: ['#d69b84', '#cc8f78', '#dcab94'] },
  m: { mat: 'brick', colors: ['#b8977c', '#a98a74', '#c2a185'] },
  b: { mat: 'brick', colors: ['#dccbad', '#d5c2a2', '#e2d5bd'] },
  e: { mat: 'plaster', colors: ['#ecdcb8', '#e8d3a8', '#efe3cb'] }, // crema
  w: { mat: 'plaster', colors: ['#f2eee6', '#f0ebdf', '#eceae4'] },
  o: { mat: 'plaster', colors: ['#dcae6c', '#e0b878', '#d3a066'] }, // ocre y albero
  a: { mat: 'plaster', colors: ['#c4785c', '#bd6f55', '#cc8468'] }, // almagre
  s: { mat: 'plaster', colors: ['#e6b896', '#e9c4a6', '#dfae8c'] }, // salmón
  n: { mat: 'plaster', colors: ['#c9c6bf', '#b9b6b0', '#d3d0c8'] },
  v: { mat: 'plaster', colors: ['#b9c4a2', '#c4ccae'] },
  z: { mat: 'plaster', colors: ['#a9bccb', '#b8c7d2'] },
} as const satisfies Record<string, { mat: 'stone' | 'brick' | 'plaster'; colors: readonly string[] }>;

export type Wall = keyof typeof WALLS;
export type Joinery = 'b' | 'm' | 'v' | 'n';
export interface Ficha {
  wall: Wall;
  /** Plantas desde la primera; la última vale para las que falten. */
  floors: string[];
  attic: string | null;
  ground: string;
  groundWall: Wall | null;
  joinery: Joinery | null;
  surrounds: boolean | null;
}

/** `2(vb)3v` → `vbvbvvv` */
export function expand(s: string): string {
  let out = '';
  for (let i = 0; i < s.length;) {
    const m = /^(\d+)(?:\(([^()]*)\)|(.))/.exec(s.slice(i));
    if (m) { out += (m[2] === undefined ? m[3] : expand(m[2])).repeat(Math.min(80, +m[1])); i += m[0].length; } else out += s[i++];
  }
  return out;
}

/** Lee una ficha; lanza un error que dice qué está mal. */
export function parseFicha(code: string): Ficha {
  const [wall, up, low, ...extra] = code.trim().split(/\s+/);
  const bad = (why: string) => new Error(`Ficha «${code}»: ${why}`);
  if (!Object.hasOwn(WALLS, wall)) throw bad(`muro desconocido «${wall}»`);
  if (!up || !low) throw bad('faltan los vanos o el bajo');
  const [body, attic] = up.split('^');
  const floors = body.split('/').map(expand);
  for (const f of attic === undefined ? floors : [...floors, expand(attic)]) if (!/^[vVaqbBtTmg.]+$/.test(f)) throw bad(`vanos «${f}»`);
  const [ground, gw] = low.split(':');
  const g = expand(ground);
  if (!/^[cCpPvgs.]+$/.test(g)) throw bad(`bajo «${g}»`);
  if (gw !== undefined && !Object.hasOwn(WALLS, gw)) throw bad(`muro del bajo «${gw}»`);
  const f: Ficha = { wall: wall as Wall, floors, attic: attic === undefined ? null : expand(attic), ground: g, groundWall: (gw as Wall) ?? null, joinery: null, surrounds: null };
  for (const x of extra) {
    if (/^#[bmvn]$/.test(x)) f.joinery = x[1] as Joinery;
    else if (/^[+-]r$/.test(x)) f.surrounds = x[0] === '+';
    else throw bad(`extra desconocido «${x}»`);
  }
  return f;
}
