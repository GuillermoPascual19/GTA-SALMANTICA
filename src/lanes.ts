import type { Road } from './types';

/** Ancho de una banda de aparcamiento en línea (m). */
export const PARK_W = 2.1;
/** Lo que hace falta para que se crucen dos coches (m). */
const PASS_W = 4.4;

/**
 * Reparto de una calzada en carriles y bandas de aparcamiento. Los desplazamientos son respecto al eje de la vía,
 * positivos hacia la derecha según su trazado en OSM. Lo comparten las marcas viales y el tráfico, para que los
 * coches vayan por donde está pintado.
 */
export interface LaneLayout {
  /** Carriles en el sentido del trazado y en el contrario. */
  fwd: number;
  back: number;
  /** Ancho de carril. */
  lw: number;
  /** Bordes izquierdo y derecho de la zona de circulación. */
  left: number;
  right: number;
  /** Línea que separa los sentidos (solo si hay dos y caben). */
  axis: number | null;
  /** Doble sentido sin sitio para pintar dos carriles: cada uno se arrima a su derecha para poder cruzarse. */
  shared: boolean;
  parkRight: boolean;
  parkLeft: boolean;
}

export function laneLayout(r: Pick<Road, 'w' | 'o' | 'ln' | 'pk'>): LaneLayout {
  let lanes = r.ln ?? (r.o ? (r.w >= 10 ? 2 : 1) : r.w >= 13 ? 4 : r.w >= 6 ? 2 : 1);
  while (lanes > 1 && r.w / lanes < 2.6) lanes--;
  let parkRight = !!((r.pk ?? 0) & 1), parkLeft = !!((r.pk ?? 0) & 2);
  const free = () => r.w - (parkRight ? PARK_W : 0) - (parkLeft ? PARK_W : 0);
  // si no caben los coches aparcados y los carriles, sobra el aparcamiento (en la calle estará fuera de la calzada)
  const shared = !r.o && lanes === 1;
  if (free() / lanes < (shared ? PASS_W : 2.8)) parkLeft = false;
  if (free() / lanes < (shared ? PASS_W : 2.8)) parkRight = false;
  const left = -r.w / 2 + (parkLeft ? PARK_W : 0), right = r.w / 2 - (parkRight ? PARK_W : 0);
  const lw = (right - left) / lanes;
  const back = r.o ? 0 : Math.floor(lanes / 2);
  const fwd = r.o === -1 ? 0 : lanes - back;
  return {
    fwd: r.o === -1 ? 0 : fwd, back: r.o === -1 ? lanes : back, lw, left, right,
    axis: r.o || lanes < 2 ? null : left + back * lw, parkRight, parkLeft, shared,
  };
}

/** Centro de cada carril de un sentido, medido hacia la derecha de quien circula (el primero es el de la derecha). */
export function laneOffsets(l: LaneLayout, forward: boolean): number[] {
  const n = forward ? l.fwd : l.back;
  if (l.shared) return [Math.max((l.right - l.left) / 4, PASS_W / 4) + ((l.left + l.right) / 2) * (forward ? 1 : -1)];
  const max = Math.min(l.lw, 3.6); // en carriles muy anchos se circula cerca del borde, no por el medio
  return Array.from({ length: n }, (_, i) => (forward ? l.right : -l.left) - max / 2 - i * l.lw - (l.fwd + l.back === 1 ? (l.lw - max) / 2 : 0));
}
