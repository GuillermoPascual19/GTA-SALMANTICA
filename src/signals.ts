import * as THREE from 'three';
import { tileGroup } from './chunks';
import { pointInRing } from './geometry';
import { mergeColored } from './meshes';
import { CarriagewayIndex } from './roads';
import { SpatialGrid } from './spatialGrid';
import { surfaceY } from './terrain';
import type { City, Flat, SignalApproach } from './types';

export type Light = 'verde' | 'ambar' | 'rojo';

/** Ciclo de un regulador (s): verde y ámbar de cada fase, con todos en rojo entre una y otra. */
const GREEN = [16, 12], AMBER = 3, CLEAR = 2;
const CYCLE = GREEN[0] + GREEN[1] + 2 * (AMBER + CLEAR);

/** Luz de una fase en el instante `t`. Cada regulador va desfasado para que no cambien todos a la vez. */
export function lightAt(g: number, phase: 0 | 1, t: number): Light {
  let s = (((t + g * 7.3) % CYCLE) + CYCLE) % CYCLE;
  if (phase === 1) s = (s - (GREEN[0] + AMBER + CLEAR) + CYCLE) % CYCLE;
  return s < GREEN[phase] ? 'verde' : s < GREEN[phase] + AMBER ? 'ambar' : 'rojo';
}

/** ¿Le da tiempo a cruzar en `secs` segundos a quien empieza en `t`? */
export function canWalk(s: { g: number; f: 0 | 1 }, t: number, secs: number) {
  for (let q = 0; q <= Math.min(secs, 14); q += 0.5) if (lightAt(s.g, s.f, t + q) !== 'rojo') return false;
  return true;
}

const ON = { rojo: new THREE.Color('#ff2a1c'), ambar: new THREE.Color('#ffae1a'), verde: new THREE.Color('#2dff8a') };
const OFF = { rojo: new THREE.Color('#3a0f0c'), ambar: new THREE.Color('#3a290c'), verde: new THREE.Color('#0c3320') };
const BODY = '#1b1d1e';

/** Caja con viseras; mira hacia -z (hacia quien llega). */
function head(y: number, lamps: number, x = 0): [THREE.BufferGeometry, string][] {
  const h = lamps * 0.3 + 0.06;
  const parts: [THREE.BufferGeometry, string][] = [[new THREE.BoxGeometry(0.32, h, 0.2).translate(x, y + h / 2, 0), BODY]];
  for (let i = 0; i < lamps; i++) parts.push([new THREE.CylinderGeometry(0.135, 0.135, 0.17, 10, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, y + 0.18 + i * 0.3, -0.18), BODY]);
  return parts;
}

/**
 * Sitio del poste de un acceso: junto a la línea de detención, a la derecha o, si no se puede, en la mediana. Donde
 * confluyen varias calzadas hay que retroceder hasta encontrar acera: sin poste, los coches pararían ante nada.
 */
export function signalPost(s: Pick<SignalApproach, 'p' | 'd' | 'w'>, free: (x: number, z: number) => boolean): { x: number; z: number; side: 1 | -1 } | null {
  for (const back of [0, 2, 4, 6, 9, 12, 16, 20]) for (const gap of [0.55, 0.3]) for (const side of [1, -1] as const) {
    const off = (s.w / 2 + gap) * side, x = s.p[0] - s.d[1] * off - s.d[0] * back, z = s.p[1] + s.d[0] * off - s.d[1] * back;
    if (free(x, z)) return { x, z, side };
  }
  return null;
}

interface Lamp { g: number; f: 0 | 1; ped: boolean; color: Light; mesh?: THREE.InstancedMesh; i?: number }
/** Lado de las zonas en que se reparten (m): solo se procesan las que se ven. */
const ZONE = 160;

/** Semáforos de verdad: uno por acceso (y otro en alto en las calles anchas), y los de los peatones en sus pasos. */
export class Signals {
  readonly group = new THREE.Group();
  private readonly lamps: Lamp[] = [];
  private readonly lights: THREE.InstancedMesh[] = [];
  private time = 0;
  private stamp = -1;

  constructor(city: City) {
    const list = city.signals ?? [], M: THREE.Matrix4[] = [];
    const posts: THREE.Matrix4[] = [], masts: THREE.Matrix4[] = [], peds: THREE.Matrix4[] = [];
    const place = (x: number, z: number, dx: number, dz: number) =>
      new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(x, surfaceY(x, z), z);
    const lamp = (m: THREE.Matrix4, x: number, y: number, r: number, l: Lamp) => {
      M.push(m.clone().multiply(new THREE.Matrix4().makeScale(r, r, r).setPosition(x, y, -0.105)));
      this.lamps.push(l);
    };
    const three = (m: THREE.Matrix4, x: number, y: number, s: SignalApproach) =>
      (['verde', 'ambar', 'rojo'] as const).forEach((color, i) => lamp(m, x, y + 0.18 + i * 0.3, 0.12, { g: s.g, f: s.f, ped: false, color }));
    // el poste va en la acera: a la derecha; si ahí hay otra calzada, a la izquierda (mediana)
    const road = new CarriagewayIndex(city.roads, 0.1), walls = new SpatialGrid<Flat>(24);
    for (const b of city.buildings) walls.addRing(b.r, b.r);
    for (const s of list) {
      const at = signalPost(s, (x, z) => !road.hits(x, z) && !walls.near(x, z)?.some((r) => pointInRing(x, z, r)));
      if (!at) continue;
      const { side } = at, m = place(at.x, at.z, s.d[0], s.d[1]);
      const wide = side > 0 && s.w >= 7;
      (wide ? masts : posts).push(m);
      three(m, 0, 2.3, s);
      if (wide) three(m, 3.4, 5.1, s); // +x del poste es la izquierda del conductor: hacia la calzada
    }
    for (const c of city.crossings ?? []) {
      if (!c.s) continue;
      let near: SignalApproach | null = null, best = 30;
      for (const s of list) {
        const d = Math.hypot(s.p[0] - c.p[0], s.p[1] - c.p[1]);
        if (d < best && Math.abs(s.d[0] * c.u[0] + s.d[1] * c.u[1]) > 0.7) { best = d; near = s; }
      }
      if (!near) continue;
      for (const k of [-1, 1]) { // uno en cada acera, mirando a la de enfrente
        const off = k * (c.w / 2 + 0.7), rx = -c.u[1], rz = c.u[0];
        const x = c.p[0] + rx * off + c.u[0] * 2.3, z = c.p[1] + rz * off + c.u[1] * 2.3;
        if (road.hits(x, z)) continue;
        const m = place(x, z, rx * k, rz * k);
        peds.push(m);
        lamp(m, 0, 2.28, 0.1, { g: near.g, f: near.f, ped: true, color: 'verde' });
        lamp(m, 0, 2.58, 0.1, { g: near.g, f: near.f, ped: true, color: 'rojo' });
      }
    }
    const pole = (h: number, r = 0.055) => [new THREE.CylinderGeometry(r, r * 1.2, h, 8).translate(0, h / 2, 0.1), '#3b4043'] as [THREE.BufferGeometry, string];
    const models: [THREE.BufferGeometry, THREE.Matrix4[]][] = [
      [mergeColored([pole(3.2), ...head(2.3, 3)]), posts],
      [mergeColored([pole(5.9, 0.08), [new THREE.BoxGeometry(3.5, 0.1, 0.1).translate(1.7, 5.8, 0.1), '#3b4043'], ...head(2.3, 3), ...head(5.1, 3, 3.4)]), masts],
      [mergeColored([pole(2.8), ...head(2.1, 2)]), peds],
    ];
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    for (const [geo, at] of models) {
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, at.length));
      mesh.count = at.length;
      at.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = true;
      mesh.name = 'signals';
      this.group.add(mesh);
    }
    tileGroup(this.group, ZONE);
    const zones = new Map<string, number[]>();
    M.forEach((m, i) => {
      const k = `${Math.floor(m.elements[12] / ZONE)},${Math.floor(m.elements[14] / ZONE)}`, z = zones.get(k);
      if (z) z.push(i); else zones.set(k, [i]);
    });
    const disc = new THREE.CircleGeometry(1, 12).rotateY(Math.PI), glow = new THREE.MeshBasicMaterial({ toneMapped: false });
    for (const list of zones.values()) {
      const mesh = new THREE.InstancedMesh(disc, glow, list.length);
      list.forEach((k, i) => { mesh.setMatrixAt(i, M[k]); mesh.setColorAt(i, OFF.rojo); Object.assign(this.lamps[k], { mesh, i }); });
      this.lights.push(mesh);
      this.group.add(mesh);
    }
    this.update(0);
  }

  /** Lo que ve quien llega por un acceso. */
  state(s: { g: number; f: 0 | 1 }): Light { return lightAt(s.g, s.f, this.time); }

  /** ¿Tienen rojo los coches de aquí a `secs` segundos? Es lo que mira quien va a cruzar a pie. */
  walk(s: { g: number; f: 0 | 1 }, secs: number) { return canWalk(s, this.time, secs); }

  update(dt: number) {
    this.time += dt;
    const now = Math.floor(this.time * 5);
    if (now === this.stamp || !this.lamps.length) return;
    this.stamp = now;
    this.lamps.forEach((l) => {
      const s = lightAt(l.g, l.f, this.time);
      let on = s === l.color;
      if (l.ped) {
        // el peatón pasa mientras los coches tienen rojo; el verde parpadea justo antes de acabar
        const soon = lightAt(l.g, l.f, this.time + 3) !== 'rojo', go = s === 'rojo' && lightAt(l.g, l.f, this.time + 0.6) === 'rojo';
        on = l.color === 'rojo' ? !go : go && (!soon || now % 4 < 2);
      }
      l.mesh!.setColorAt(l.i!, (on ? ON : OFF)[l.color]);
    });
    for (const m of this.lights) m.instanceColor!.needsUpdate = true;
  }
}
