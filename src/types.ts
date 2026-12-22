/** Formato de public/city/city.json (lo genera scripts/build-city.mjs). */
export type Flat = number[]; // [x0, z0, x1, z1, ...] en metros

export interface Road {
  id: number;
  n: string | null; // nombre
  k: string; // tipo de highway
  w: number; // ancho en metros
  o: 0 | 1 | -1; // sentido único
  b: 0 | 1; // puente
  tu: 0 | 1; // túnel
  l: number; // layer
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
}

export interface Named {
  n: string;
  p: [number, number];
  k?: string;
}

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
  plazas: (Poly & { n: string | null })[];
  buildings: Building[];
  water: Poly[];
  rivers: { n: string | null; p: Flat }[];
  green: (Poly & { n: string | null; k: string })[];
  places: Named[];
  landmarks: Named[];
}

/** public/city/catastro.json: edificios derivados del Catastro (fichero aparte por licencia). */
export interface CatastroFile {
  meta: { attribution: string; accessed: string };
  /** Sin los campos vacíos (holes, m, c), que se rellenan al cargar. */
  buildings: (Omit<Building, 'holes' | 'm' | 'c'> & Partial<Pick<Building, 'holes' | 'm' | 'c'>>)[];
}
