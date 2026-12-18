// Genera una ciudad sintética pequeña (cuadrícula) para tests y smoke test.
// Uso: node tests/fixtures/make-city.mjs tests/fixtures/city.json
import { writeFileSync } from 'node:fs';
const N = 8, S = 60, O = -(N * S) / 2; // 8x8 manzanas de 60 m
const roads = []; let id = 1;
const kinds = ['primary', 'residential', 'tertiary', 'secondary'];
for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) {
  const a = O + i * S, b = O + j * S, c = b + S;
  roads.push({ id: id++, n: `Calle ${i}`, k: kinds[i % 4], w: 9, o: i === 2 ? 1 : 0, b: 0, tu: 0, l: 0, p: [a, b, a, c] });
  roads.push({ id: id++, n: `Avenida ${i}`, k: kinds[(i + 1) % 4], w: 9, o: 0, b: 0, tu: 0, l: 0, p: [b, a, c, a] });
}
roads.push({ id: id++, n: 'Rúa Peatonal', k: 'pedestrian', w: 7, o: 0, b: 0, tu: 0, l: 0, p: [O + 30, O + 30, O + 90, O + 30] });
roads.push({ id, n: 'Puente Romano', k: 'footway', w: 4, o: 0, b: 1, tu: 0, l: 1, p: [0, 260, 0, 320] });
const buildings = [];
const sq = (x, z, s) => [x, z, x + s, z, x + s, z + s, x, z + s];
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  if (i === 4 && j === 4) continue; // la plaza
  const x = O + i * S + 8, z = O + j * S + 8;
  for (let k = 0; k < 4; k++) {
    buildings.push({ r: sq(x + (k % 2) * 23, z + Math.floor(k / 2) * 23, 20), holes: [], h: 8 + ((i * 7 + j * 3 + k) % 5) * 3.3, m: 0, c: null, n: null, t: null });
  }
}
buildings[0].n = 'Catedral Nueva'; buildings[0].t = 'cathedral'; buildings[0].h = 40;
const city = {
  meta: { name: 'Salamanca (datos de prueba)', center: { lat: 40.96503, lon: -5.66405 }, halfSize: 300, generated: '2026-01-01T00:00:00.000Z', osmTimestamp: null, attribution: '© colaboradores de OpenStreetMap (ODbL)' },
  roads,
  plazas: [{ n: 'Plaza Mayor', r: sq(O + 4 * S + 6, O + 4 * S + 6, 48), holes: [] }],
  buildings,
  water: [{ r: [-300, 280, 300, 280, 300, 300, -300, 300], holes: [] }],
  rivers: [{ n: 'Río Tormes', p: [-300, 290, 300, 290] }],
  green: [{ n: 'Huerto de Calixto y Melibea', k: 'garden', r: sq(O - 50, O, 40), holes: [] }],
  places: [{ n: 'Centro', p: [0, 0] }],
  landmarks: [{ n: 'Catedral Nueva', p: [O + 18, O + 18], k: 'cathedral' }],
};
writeFileSync(process.argv[2], JSON.stringify(city));
