import { afterEach, describe, expect, it } from 'vitest';
import { PhotoWalls } from '../../../src/build/photos';
import { Texture } from 'three';
import { barrierWall } from '../../../src/build/barriers';
import { Builder } from '../../../src/build/builder';
import { stairs } from '../../../src/build/stairs';
import { Collider, Spring, substeps, type Wall } from '../../../src/physics';
import { JUMP_SPEED, PLAYER_GRAVITY, Player } from '../../../src/player';
import { PlayerCar, type DriveInput } from '../../../src/vehicle';
import { bridgeRails, setTerrain, setWalkSurface, surfaceAt, type TerrainFile } from '../../../src/terrain';

/** Rejilla n×n cada `step` m desde (0, 0) con la altura que diga `f(x, z)`. */
function terrain(f: (x: number, z: number) => number, n = 41, step = 10, x0 = -200, z0 = -200): TerrainFile {
  const h = new Int16Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = Math.round(f(x0 + i * step, z0 + j * step) * 10);
  let bin = '';
  for (const b of new Uint8Array(h.buffer)) bin += String.fromCharCode(b);
  return { meta: { attribution: 'prueba', baseElevation: 800 }, origin: [x0, z0], step, n, h: btoa(bin) };
}

const flat = () => setTerrain(terrain(() => 0));
const none = new Collider([]);
const idle = { x: 0, z: 0, run: false };
const drive = (car: PlayerCar, secs: number, input: Partial<DriveInput>, collider = none) => {
  const inp: DriveInput = { throttle: 0, steer: 0, handbrake: false, ...input };
  for (let t = 0; t < secs; t += 1 / 60) car.update(1 / 60, inp, collider, []);
};

afterEach(() => setWalkSurface([], 0));

/** Muro de contención de OSM con 3 m de desnivel, y una escalera a su lado. */
describe('muros y escaleras', () => {
  const walls: Wall[] = [];
  const build = () => {
    walls.length = 0;
    setTerrain(terrain((_, z) => (z < 0 ? 3 : 0)));
    barrierWall(new Builder(), { p: [-50, 0, 0, 0], k: 'r' }, '#cccccc', walls);
    stairs(new Builder(), [{ id: 1, n: null, k: 'steps', w: 3, o: 0, b: 0, tu: 0, l: 0, p: [10, 8, 10, -8] }], 0, '#cccccc', walls);
    return new Collider(walls);
  };
  afterEach(() => setTerrain(terrain(() => 0)));

  it('ni el coche ni quien va a pie cruzan el muro', () => {
    const col = build(), car = new PlayerCar(36), p = new Player();
    car.place(-20, 15, Math.PI);
    drive(car, 4, { throttle: 1 }, col);
    expect(car.pos.z).toBeGreaterThan(0);
    p.place(-20, 5);
    for (let t = 0; t < 5; t += 1 / 60) p.update(1 / 60, { x: 0, z: -1, run: true, jump: true }, 0, col);
    expect(p.pos.z).toBeGreaterThan(0);
  });

  it('por la escalera se sube a pie, pero no en coche', () => {
    const col = build(), car = new PlayerCar(36), p = new Player();
    car.place(10, 20, Math.PI);
    drive(car, 4, { throttle: 1 }, col);
    expect(car.pos.z).toBeGreaterThan(5);
    p.place(10, 12);
    for (let t = 0; t < 11; t += 1 / 60) p.update(1 / 60, { x: 0, z: -1, run: false }, 0, col);
    expect(p.pos.z).toBeLessThan(-8);
  });
});

describe('utilidades de física', () => {
  it('trocea el paso para que nada atraviese paredes aunque baje el framerate', () => {
    expect(substeps(1 / 60)).toEqual({ n: 2, h: 1 / 120 });
    expect(substeps(0.05).n).toBe(5);
    expect(substeps(10).n).toBe(8); // con un tirón enorme no se congela el navegador
  });

  it('el muelle amortiguado vuelve al reposo', () => {
    const s = new Spring(60, 0.45);
    s.kick(-2);
    for (let i = 0; i < 300; i++) s.step(0, 1 / 60);
    expect(Math.abs(s.x)).toBeLessThan(1e-3);
  });

  it('las fachadas chocan a cualquier altura y los pretiles solo a la suya', () => {
    const c = new Collider([
      { ax: 0, az: -10, bx: 0, bz: 10 },
      { ax: 10, az: -10, bx: 10, bz: 10, y0: 5, y1: 7 },
    ]);
    const p = { x: 0.2, z: 0 };
    expect(c.resolve(p, 0.5, 100, 102)).toBe(true);
    expect(p.x).toBeCloseTo(0.5);
    expect(c.contact.nx).toBeCloseTo(1);
    const under = { x: 10.2, z: 0 };
    expect(c.resolve(under, 0.5, 0, 1.8)).toBe(false); // por debajo del puente
    const on = { x: 10.2, z: 0 };
    expect(c.resolve(on, 0.5, 5.3, 7.1)).toBe(true); // sobre el tablero
  });
});

describe('personaje (gravedad, salto y caída)', () => {
  it('salta a la altura de una persona y vuelve al suelo', () => {
    flat();
    const p = new Player();
    p.place(0, 0);
    let top = 0;
    p.update(1 / 60, { ...idle, jump: true }, 0, none);
    for (let i = 0; i < 90; i++) { p.update(1 / 60, { ...idle, jump: true }, 0, none); top = Math.max(top, p.pos.y); }
    expect(top).toBeCloseTo(JUMP_SPEED ** 2 / (2 * PLAYER_GRAVITY), 1);
    expect(p.pos.y).toBe(0);
    expect(p.grounded).toBe(true);
    // mantener pulsado no encadena saltos
    for (let i = 0; i < 60; i++) p.update(1 / 60, { ...idle, jump: true }, 0, none);
    expect(p.pos.y).toBe(0);
  });

  it('cae con gravedad al salir de un tablero y no se queda flotando', () => {
    flat();
    setWalkSurface([{ p: [-50, 0, 50, 0], w: 4, deck: [6, 6] }], 0);
    const p = new Player();
    p.place(0, 0);
    expect(p.pos.y).toBeCloseTo(6);
    // se teletransporta fuera del tablero a la misma altura: tiene que caer, no aparecer abajo
    p.pos.z = 20;
    p.update(1 / 60, idle, 0, none);
    expect(p.grounded).toBe(false);
    expect(p.pos.y).toBeGreaterThan(5.5);
    for (let i = 0; i < 120; i++) p.update(1 / 60, idle, 0, none);
    expect(p.pos.y).toBe(0);
  });

  it('pasa por debajo de un puente sin subirse al tablero', () => {
    flat();
    setWalkSurface([{ p: [-50, 0, 50, 0], w: 4, deck: [6, 6] }], 0);
    const p = new Player();
    p.place(0, 20, 0);
    const c = new Collider([...bridgeRails()]);
    // camina hacia -z (cámara mirando a -z: adelante)
    for (let i = 0; i < 360; i++) p.update(1 / 60, { x: 0, z: -1, run: true }, 0, c);
    expect(p.pos.z).toBeLessThan(-5);
    expect(p.pos.y).toBe(0);
  });

  it('los pretiles no dejan caerse del puente', () => {
    flat();
    setWalkSurface([{ p: [-50, 0, 50, 0], w: 4, deck: [6, 6] }], 0);
    const p = new Player();
    p.place(0, 0);
    const c = new Collider([...bridgeRails()]);
    for (let i = 0; i < 240; i++) p.update(1 / 60, { x: 0, z: -1, run: true }, 0, c);
    expect(Math.abs(p.pos.z)).toBeLessThan(2.25);
    expect(p.pos.y).toBeCloseTo(6);
  });

  it('cuesta arriba se anda más despacio que en llano', () => {
    setTerrain(terrain((_x, z) => -z * 0.2)); // sube un 20 % hacia -z
    const p = new Player();
    p.place(0, 0);
    for (let i = 0; i < 60; i++) p.update(1 / 60, { x: 0, z: -1, run: false }, 0, none);
    const uphill = -p.pos.z;
    flat();
    const q = new Player();
    q.place(0, 0);
    for (let i = 0; i < 60; i++) q.update(1 / 60, { x: 0, z: -1, run: false }, 0, none);
    expect(uphill).toBeLessThan(-q.pos.z * 0.85);
    expect(p.grounded).toBe(true);
  });
});

describe('coche (inercia, cuestas, derrape, choques)', () => {
  it('acelera, conserva la inercia y se detiene solo', () => {
    flat();
    const car = new PlayerCar(80 / 3.6);
    car.place(0, 0, 0);
    drive(car, 3, { throttle: 1 });
    expect(car.speed).toBeGreaterThan(13);
    const z = car.pos.z;
    drive(car, 1, {});
    expect(car.pos.z - z).toBeGreaterThan(8); // sigue avanzando sin acelerar
    drive(car, 20, {});
    expect(car.speed).toBe(0);
  });

  it('en una cuesta fuerte se va hacia abajo en punto muerto y sube más lento', () => {
    setTerrain(terrain((_x, z) => z * 0.25)); // 25 % hacia +z
    const car = new PlayerCar(80 / 3.6);
    car.place(0, 0, 0); // mirando cuesta arriba
    drive(car, 2, {});
    expect(car.pos.z).toBeLessThan(-0.5);
    car.place(0, 0, 0);
    drive(car, 3, { throttle: 1 });
    const up = car.speed;
    flat();
    const flatCar = new PlayerCar(80 / 3.6);
    flatCar.place(0, 0, 0);
    drive(flatCar, 3, { throttle: 1 });
    expect(up).toBeLessThan(flatCar.speed - 4);
  });

  it('en una cuesta suave el freno lo sujeta', () => {
    setTerrain(terrain((_x, z) => z * 0.08));
    const car = new PlayerCar(80 / 3.6);
    car.place(0, 0, 0);
    drive(car, 3, {});
    expect(Math.abs(car.pos.z)).toBeLessThan(0.05);
  });

  it('con el freno de mano en curva derrapa (velocidad lateral)', () => {
    flat();
    const car = new PlayerCar(120 / 3.6);
    car.place(0, 0, 0);
    drive(car, 4, { throttle: 1 });
    let maxSlip = 0;
    for (let i = 0; i < 40; i++) { drive(car, 1 / 60, { steer: 1, handbrake: true }); maxSlip = Math.max(maxSlip, Math.abs(car.slip)); }
    expect(maxSlip).toBeGreaterThan(2);
    const grip = new PlayerCar(120 / 3.6);
    grip.place(0, 0, 0);
    drive(grip, 4, { throttle: 1 });
    let gripSlip = 0;
    for (let i = 0; i < 40; i++) { drive(grip, 1 / 60, { steer: 1 }); gripSlip = Math.max(gripSlip, Math.abs(grip.slip)); }
    expect(gripSlip).toBeLessThan(maxSlip / 2);
  });

  it('un toque de freno de mano cruza el coche y al soltar se recoloca solo', () => {
    flat();
    const angle = (c: PlayerCar) => Math.abs(Math.atan2(c.slip, c.speed));
    const car = new PlayerCar(130 / 3.6);
    car.place(0, 0, 0);
    car.vel.set(0, 0, 60 / 3.6);
    let max = 0;
    for (let i = 0; i < 66; i++) { drive(car, 1 / 60, { throttle: 1, steer: 1, handbrake: i < 48 }); max = Math.max(max, angle(car)); }
    expect(max).toBeGreaterThan(0.45); // se cruza de verdad…
    expect(max).toBeLessThan(1); // …sin trompo
    expect(car.kmh).toBeGreaterThan(40);
    drive(car, 1.2, { throttle: 1 });
    expect(angle(car)).toBeLessThan(0.05);
    expect(car.drift).toBeLessThan(0.05);
  });

  it('el freno de mano sin girar solo frena, no cruza el coche', () => {
    flat();
    const car = new PlayerCar(80 / 3.6);
    car.place(0, 0, 0);
    car.vel.set(0, 0, 14);
    drive(car, 3, { handbrake: true });
    expect(car.kmh).toBe(0);
    expect(Math.abs(car.yaw)).toBeLessThan(0.01);
  });

  it('contra una pared rebota y desliza en vez de atravesarla', () => {
    flat();
    const wall = new Collider([{ ax: -100, az: 30, bx: 100, bz: 30 }]);
    const car = new PlayerCar(160 / 3.6);
    car.place(0, 0, 0.5); // en diagonal hacia la pared
    drive(car, 6, { throttle: 1 }, wall);
    expect(car.pos.z).toBeLessThan(30 - 1.0 + 0.01);
    expect(car.impact).toBeGreaterThanOrEqual(0);
    expect(car.pos.x).toBeGreaterThan(10); // se ha deslizado a lo largo de la pared
  });

  it('a toda velocidad sobre un cambio de rasante despega y vuelve a caer', () => {
    // sube un 15 % hasta z = 0 y luego baja un 15 %; a 72 km/h el suelo se cae a 3 m/s
    setTerrain(terrain((_x, z) => -Math.abs(z) * 0.15 + 30));
    const car = new PlayerCar(160 / 3.6);
    car.place(0, -30, 0);
    car.vel.set(0, 0, 20);
    let air = 0;
    for (let i = 0; i < 180; i++) { drive(car, 1 / 60, {}); if (!car.grounded) air++; }
    expect(air).toBeGreaterThan(3);
    expect(car.grounded).toBe(true);
    expect(car.pos.y).toBeCloseTo(surfaceAt(car.pos.x, car.pos.z), 1);
  });
});

it('proyecta el recorte de contención en la cara exterior y lo excluye de los edificios', () => {
  flat();
  const photos = new PhotoWalls([{ map: new Texture(), normalMap: new Texture(), faces: [{
    name: 'prueba', source: 'test', license: 'CC0', barrier: true,
    a: [0, 0], b: [10, 0], base: 0, height: 3, uv: [0, 0, 1, 1],
  }] }]);
  expect(photos.on(10, 0, 0, 0)).toEqual([]);
  barrierWall(new Builder(), { p: [0, 0, 10, 0], k: 'r', h: 3 }, '#cccccc', [], photos);
  const { pos } = photos.pages[0].builder;
  expect(pos.length).toBe(36);
  for (let i = 2; i < pos.length; i += 3) expect(pos.data[i]).toBeCloseTo(0.275);
});

it('en un quiebro del muro las fotos casan en la bisectriz y ningún tramo asoma por la cara del otro', () => {
  flat();
  const face = (a: [number, number], b: [number, number]) => ({ name: 'p', source: 't', license: 'CC0', barrier: true, a, b, base: 0, height: 3, uv: [0, 0, 1, 1] as [number, number, number, number] });
  const turn = Math.PI / 12, ex = 10 + 10 * Math.cos(turn), ez = -10 * Math.sin(turn);
  const photos = new PhotoWalls([{ map: new Texture(), normalMap: new Texture(), faces: [face([0, 0], [10, 0]), face([10, 0], [ex, ez])] }]);
  const b = new Builder();
  barrierWall(b, { p: [0, 0, 10, 0, ex, ez], k: 'r', h: 3 }, '#cccccc', [], photos);
  const points = (g: Builder) => Array.from({ length: g.pos.length / 3 }, (_, i) => [g.pos.data[i * 3], g.pos.data[i * 3 + 2]]);
  // la cara con foto mira a +z: en la esquina los dos tramos comparten vértice
  const corner = [10 + 0.275 * Math.tan(turn / 2), 0.275], near = points(photos.pages[0].builder).filter(([x]) => Math.abs(x - 10) < 1);
  expect(near.length).toBeGreaterThan(5);
  for (const [x, z] of near) expect(Math.hypot(x - corner[0], z - corner[1])).toBeLessThan(0.001);
  // el murete (sin la coronación, que vuela 6 cm) no pasa del plano de la foto del segundo tramo
  const n = [Math.sin(turn), Math.cos(turn)];
  const wall = points(b).filter((_, i) => b.pos.data[i * 3 + 1] < 3);
  for (const [x, z] of wall.filter(([x]) => x > 10)) expect((x - 10) * n[0] + z * n[1]).toBeLessThan(0.275);
});
