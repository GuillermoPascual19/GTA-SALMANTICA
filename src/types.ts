import type { Kind } from './build/rotulo';

/** Formato de public/city/city.json (lo genera scripts/build-city.mjs). */
export type Flat = number[]; // [x0, z0, x1, z1, ...] en metros

/** Pavimento (surface de OSM): losa, adoquín, asfalto u hormigón, tierra. */
export type Paving = 'l' | 'a' | 'f' | 't';

export interface Road {
  id: number;
  n: string | null; // nombre
  k: string; // tipo de highway
  w: number; // ancho en metros
  o: 0 | 1 | -1; // sentido único
  b: 0 | 1; // puente
  tu: 0 | 1; // túnel
  l: number; // layer
  s?: Paving;
  ln?: number; // carriles en total
  tl?: string; // turn:lanes de OSM (de izquierda a derecha)
  rb?: 1; // glorieta
  pk?: 1 | 2 | 3; // aparcamiento en línea: derecha, izquierda o los dos lados
  rp?: 1; // escalera con rampa o abierta a vehículos
  /** Puentes: altura del tablero medida en el LiDAR del IGN (m sobre la Plaza Mayor), repartida por igual a lo largo de p. */
  dk?: number[];
  p: Flat;
}

/** Acceso con semáforo o ceda: dónde se para (sobre el eje de la vía) y hacia dónde se circula. */
export interface Approach {
  p: [number, number];
  d: [number, number];
  w: number; // ancho de la vía
  o: 0 | 1; // vía de sentido único
}
/** `g`: regulador que lo gobierna; `f`: fase (los accesos que se cruzan van en fases distintas). */
export interface SignalApproach extends Approach { g: number; f: 0 | 1 }
/** Paso de peatones: centro, dirección de la calzada, ancho y si lo regula un semáforo. */
export interface Crossing { p: [number, number]; u: [number, number]; w: number; s?: 1 }

/** Resalto: centro, dirección de la calzada, ancho y tipo (paso sobreelevado, lomo, badén hundido o bandas sonoras). */
export interface Hump { p: [number, number]; u: [number, number]; w: number; k: 'paso' | 'lomo' | 'baden' | 'bandas' }

export interface Poly {
  r: Flat;
  holes: Flat[];
}

export interface Building extends Poly {
  h: number;
  m: number;
  c: string | null;
  n?: string | null;
  t?: string | null;
  part?: 1;
  g?: number; // edificio del Catastro al que pertenece la parte (mismo aspecto)
  of?: string; // nombre del edificio de OSM del que es parte
  /** Cubierta de OSM (roof:shape: gabled, dome, pyramidal...). */
  rs?: string;
  /** Frente de terraza de derecha a izquierda desde la calle, fondo de acera y caseta (inicio, fin, retranqueo, alto en m). */
  terrace?: { edge: [number, number, number, number]; paving: number; banner?: [number, number]; hut?: [number, number, number, number] };
  rh?: number; // lo que sube la cubierta sobre el alero (incluido en h)
  rc?: string; // color de la cubierta
  rm?: string; // material de la cubierta
  ra?: 1; // cumbrera atravesada (roof:orientation=across)
  mt?: string; // material de los muros
  y?: number; // año de construcción (Catastro)
  p?: number; // plantas sobre rasante (Catastro)
  f?: string; // ficha de fachada (build/ficha.ts)
  /** Uso según el Catastro: residencial, industrial, oficinas, comercio o servicio público. */
  u?: 'r' | 'i' | 'o' | 's' | 'p';
}

export interface Named {
  n: string;
  p: [number, number];
  k?: string;
}

/** Muro de contención (r) o tapia (w); `h`, la altura si OSM la tiene. */
export interface Barrier { p: Flat; k: 'r' | 'w'; h?: number; arch?: { width: number; spring: number; fanlight?: boolean } }

export interface City {
  vents?: (readonly [number, number])[];
  meta: {
    name: string;
    center: { lat: number; lon: number };
    halfSize: number;
    generated: string;
    osmTimestamp: string | null;
    attribution: string;
    catastro?: CatastroFile['meta'];
    terrain?: string; // atribución del relieve
  };
  roads: Road[];
  plazas: (Poly & { n: string | null; s?: Paving })[];
  buildings: Building[];
  water: Poly[];
  rivers: { n: string | null; p: Flat }[];
  green: (Poly & { n: string | null; k: string })[];
  /** Árboles reales de OSM: [x0, z0, x1, z1, ...]. */
  trees?: Flat;
  /** Estatuas, cruceros y fuentes. */
  props?: { n: string | null; k: 'statue' | 'cross' | 'fountain'; p: [number, number] }[];
  cityWalls?: { p: Flat; h: number; parapet?: boolean }[];
  /** Muros de contención y tapias, ya con hueco donde se pasa (scripts/barriers.mjs). */
  barriers?: Barrier[];
  signals?: SignalApproach[];
  crossings?: Crossing[];
  yields?: Approach[];
  humps?: Hump[];
  /** Negocios a pie de calle (public/city/locales.json). */
  locales?: Local[];
  places: Named[];
  landmarks: Named[];
}

/** Un negocio: nombre, clase, posición y, si se conocen, rótulo (build/rotulo.ts), calle y número. */
export interface Local { id: string; n: string; k: Kind; x: number; z: number; s?: string; st?: string; no?: string }

/** public/city/catastro.json: edificios derivados del Catastro (fichero aparte por licencia). */
export interface CatastroFile {
  meta: { attribution: string; accessed: string };
  /** Sin los campos vacíos (holes, m, c), que se rellenan al cargar. */
  buildings: (Omit<Building, 'holes' | 'm' | 'c'> & Partial<Pick<Building, 'holes' | 'm' | 'c'>>)[];
}
