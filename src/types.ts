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
  /** Puentes: altura del tablero medida en el LiDAR del IGN (m sobre la Plaza Mayor), repartida por igual a lo largo de p. */
  dk?: number[];
  p: Flat;
}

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
  rh?: number; // lo que sube la cubierta sobre el alero (incluido en h)
  rc?: string; // color de la cubierta
  rm?: string; // material de la cubierta
  ra?: 1; // cumbrera atravesada (roof:orientation=across)
  mt?: string; // material de los muros
  y?: number; // año de construcción (Catastro)
  /** Uso según el Catastro: residencial, industrial, oficinas, comercio o servicio público. */
  u?: 'r' | 'i' | 'o' | 's' | 'p';
}

export interface Named {
  n: string;
  p: [number, number];
  k?: string;
}

export interface City {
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
  cityWalls?: { p: Flat; h: number }[];
  places: Named[];
  landmarks: Named[];
}

/** public/city/catastro.json: edificios derivados del Catastro (fichero aparte por licencia). */
export interface CatastroFile {
  meta: { attribution: string; accessed: string };
  /** Sin los campos vacíos (holes, m, c), que se rellenan al cargar. */
  buildings: (Omit<Building, 'holes' | 'm' | 'c'> & Partial<Pick<Building, 'holes' | 'm' | 'c'>>)[];
}
