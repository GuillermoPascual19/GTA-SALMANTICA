import type { Flat } from './types';

// Elementos de superficie del aparcamiento de la avenida de Portugal.
// Sus partes INSPIRE cuentan plantas del aparcamiento. En las fotos de
// enero de 2025 se ven petos y respiraderos, no viviendas ni comercios.
// Vincular a la huella, no al índice de grupo que cambia en cada importación.
const accesses: [number, number][] = [
  [134.55, -800.2], [144.15, -798.8], [204.3, -800.85],
  [197.9, -801.8], [216.5, -795.95], [251.95, -762.6],
];

export function parkingVent({ r, h }: { r: Flat; h: number }) {
  if (h > 8 || r.length < 6 || r[0] < 125 || r[0] > 260 || r[1] < -815 || r[1] > -750) return;
  for (const [x, z] of accesses) {
    let cx = 0, cz = 0;
    for (let i = 0; i < r.length; i += 2) {
      if (Math.hypot(r[i] - x, r[i+1] - z) > 3.2) { cx = Infinity; break; }
      cx += r[i] - x;
      cz += r[i+1] - z;
    }
    if (Math.hypot(cx, cz) * 2 / r.length < 0.6) return [x, z] as const;
  }
  return undefined;
}
