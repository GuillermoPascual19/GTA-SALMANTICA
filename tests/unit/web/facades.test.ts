import { describe, expect, it } from 'vitest';
import { photoFor } from '../../../src/city';
import { facadeCredits, validFaces, type BakedFace } from '../../../src/textures';

// Foto de 20 m: a es su extremo izquierdo visto desde la calle y b el derecho.
const face: BakedFace = {
  name: 'prueba', a: [0, 0], b: [20, 0], base: 0, height: 10, uv: [0.1, 0.2, 0.5, 0.9], source: 'Autor', license: 'CC BY-SA 4.0',
};

describe('fachadas fotográficas (src/city.ts, src/textures.ts)', () => {
  it('photoFor: un tramo dentro de la foto y mirando a la calle encaja, con su posición a lo largo', () => {
    // Con facing(), cada tramo A→B recorre la fachada de derecha a izquierda vista desde la calle.
    const hit = photoFor([face], 15, 0, 5, 0);
    expect(hit?.face).toBe(face);
    expect(hit?.ta).toBeCloseTo(0.75);
    expect(hit?.tb).toBeCloseTo(0.25);
  });

  it('photoFor: varias partes del mismo muro comparten la foto', () => {
    expect(photoFor([face], 20, 0.3, 12, 0.3)?.ta).toBeCloseTo(1);
    expect(photoFor([face], 12, 0.3, 0, -0.2)?.tb).toBeCloseTo(0);
  });

  it('photoFor: descarta el muro opuesto, uno alejado o uno que se sale de la foto', () => {
    expect(photoFor([face], 5, 0, 15, 0)).toBeNull(); // mira al otro lado
    expect(photoFor([face], 15, 3, 5, 3)).toBeNull(); // a 3 m de la recta
    expect(photoFor([face], 30, 0, 10, 0)).toBeNull(); // 10 m fuera de la foto
    expect(photoFor([face], 10, 0, 10, 8)).toBeNull(); // perpendicular
  });

  it('validFaces: ignora entradas mal formadas sin romper la carga', () => {
    expect(validFaces(null)).toEqual([]);
    expect(validFaces([face, { ...face, uv: [0, 0, 2, 1] }, { ...face, a: 'x' }, { ...face, height: 0 }, 3])).toEqual([face]);
  });

  it('facadeCredits: atribución sin repetir', () => {
    expect(facadeCredits([face, face, { ...face, source: 'Otro', license: 'CC BY 4.0' }]))
      .toBe('Autor (CC BY-SA 4.0); Otro (CC BY 4.0)');
  });
});
