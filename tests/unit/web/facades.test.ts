import { describe, expect, it } from 'vitest';
import { photoFor } from '../../../src/city';
import { parkingVent } from '../../../src/portugal';
import { facadeCredits, facadePages, validFaces, type BakedFace } from '../../../src/textures';

// Foto de 20 m: a es su extremo izquierdo visto desde la calle y b el derecho.
const face: BakedFace = {
  name: 'prueba', a: [0, 0], b: [20, 0], base: 0, height: 10, uv: [0.1, 0.2, 0.5, 0.9], source: 'Autor', license: 'CC BY-SA 4.0',
};

describe('fachadas fotográficas (src/city.ts, src/textures.ts)', () => {
  it('solo sustituye las huellas pequeñas conocidas del aparcamiento de Portugal', () => {
    const r = [135.4, -798.6, 132.9, -799.4, 133.7, -801.9, 136.2, -801];
    expect(parkingVent({ r, h: 4.3 })).toEqual([134.55, -800.2]);
    expect(parkingVent({ r, h: 17.5 })).toBeUndefined();
    expect(parkingVent({ r: r.map(x => x + 3), h: 4.3 })).toBeUndefined();
    expect(parkingVent({ r: [130, -805, 139, -805, 139, -795, 130, -795], h: 4.3 })).toBeUndefined();
  });

  it('photoFor: un tramo dentro de la foto y mirando a la calle encaja, con su posición a lo largo', () => {
    // Con facing(), cada tramo A→B recorre la fachada de derecha a izquierda vista desde la calle.
    const hit = photoFor([face], 15, 0, 5, 0);
    expect(hit?.face).toBe(face);
    expect(hit?.ta).toBeCloseTo(0.75);
    expect(hit?.tb).toBeCloseTo(0.25);
  });

  it('photoFor: prefiere la foto propia de un retranqueo aunque otra encaje con tolerancia', () => {
    const inset: BakedFace = { ...face, a: [5, 0.8], b: [10, 0.8] };
    expect(photoFor([face, inset], 10, 0.8, 5, 0.8)?.face).toBe(inset);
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

  it('facadeCredits: atribución corta sin repetir y la completa aparte', () => {
    const long = { ...face, source: 'Otro, Commons (recorte) https://commons.wikimedia.org/a.jpg', license: 'CC BY 4.0 https://creativecommons.org/licenses/by/4.0/' };
    const credits = facadeCredits([face, face, long, { ...long, license: 'CC0' }]);
    expect(credits.short).toBe('Autor (CC BY-SA 4.0); Otro, Commons (CC BY 4.0, CC0)');
    expect(credits.full).toContain('https://commons.wikimedia.org/a.jpg');
  });

  it('facadePages: solo rutas de láminas bajo facades/, y la principal si no hay índice', () => {
    expect(facadePages(undefined)).toEqual(['facades/']);
    expect(facadePages(['facades/', 'facades/portugal-este/', '../x/', 'https://e.com/', 3])).toEqual(['facades/', 'facades/portugal-este/']);
  });
});
