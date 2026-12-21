import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_ROADS } from './roads';
import { surfaceY } from './terrain';
import type { Edge, Graph } from './network';

/**
 * Peatones con cuatro siluetas, siete colores por persona y estampados procedurales.
 *
 * Rendimiento: una InstancedMesh por silueta (4 llamadas de dibujo, igual que antes) y un único
 * material compartido. Brazos y piernas se balancean en el vertex shader a partir de la fase de
 * cada peatón, así que la CPU solo escribe una matriz y dos números por persona y fotograma.
 * No se carga ninguna imagen: todo el detalle (rayas, cuadros, botones, ojos) sale del shader.
 */

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Huecos de color de cada persona (se empaquetan en aColA / aColB)
const SKIN = 0, TOP = 1, BOTTOM = 2, SHOES = 3, HAIR = 4, ACCENT = 5, LEGWEAR = 6;
// Extremidades que anima el shader
const NONE = 0, LEG_L = 1, LEG_R = 2, ARM_L = 3, ARM_R = 4;
const HIP_Y = 0.92;
const SHOULDER_Y = 1.47;

// Estampados de la prenda de arriba
const PLAIN = 0, STRIPES = 1, CHECKS = 2, KNIT = 3, COAT = 4;

/** Marca cada vértice con su hueco de color y su extremidad, y quita lo que el shader no usa. */
function piece(g: THREE.BufferGeometry, part: number, limb = NONE) {
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const tag = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { tag[i * 2] = part; tag[i * 2 + 1] = limb; }
  g.setAttribute('aTag', new THREE.BufferAttribute(tag, 2));
  return g;
}

const capsule = (r: number, len: number, cap = 3, seg = 8) => new THREE.CapsuleGeometry(r, len, cap, seg);

/** Cabeza, cuello, brazos con manos, piernas con zapatos y cadera: lo común a todas las siluetas. */
function baseBody(opts: { legPart: number; legR: number; torsoW: number }) {
  const parts: THREE.BufferGeometry[] = [
    piece(new THREE.SphereGeometry(0.115, 12, 8).scale(1, 1.1, 1).translate(0, 1.72, 0), SKIN),
    piece(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 6, 1, true).translate(0, 1.58, 0), SKIN),
    piece(capsule(0.2, 0.42).scale(opts.torsoW, 1, 0.65).translate(0, 1.24, 0), TOP),
    piece(new THREE.CylinderGeometry(0.17 * opts.torsoW, 0.17, 0.2, 10, 1, true).scale(1, 1, 0.7).translate(0, 0.95, 0), BOTTOM),
  ];
  for (const [sx, limb] of [[0.255 * opts.torsoW, ARM_L], [-0.255 * opts.torsoW, ARM_R]] as const) {
    parts.push(piece(capsule(0.06, 0.5, 2, 6).translate(sx, SHOULDER_Y - 0.31, 0), TOP, limb));
    parts.push(piece(new THREE.SphereGeometry(0.052, 6, 4).scale(0.9, 1.2, 0.8).translate(sx, SHOULDER_Y - 0.63, 0.01), SKIN, limb));
  }
  for (const [sx, limb] of [[0.1, LEG_L], [-0.1, LEG_R]] as const) {
    parts.push(piece(capsule(opts.legR, 0.86 - opts.legR * 2, 2, 6).translate(sx, HIP_Y - 0.43, 0), opts.legPart, limb));
    parts.push(piece(capsule(0.06, 0.14, 1, 6).rotateX(Math.PI / 2).scale(1, 0.85, 1).translate(sx, 0.055, 0.035), SHOES, limb));
  }
  return parts;
}

/** Pelo corto: casquete inclinado hacia atrás para dejar la frente y los ojos a la vista. */
const shortHair = () => piece(
  new THREE.SphereGeometry(0.126, 12, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(1, 1.1, 1).rotateX(-0.4).translate(0, 1.73, -0.005),
  HAIR,
);

/** Melena: casquete más una caída por la espalda. */
const longHair = () => [
  shortHair(),
  piece(capsule(0.1, 0.22, 2, 8).scale(1.15, 1, 0.55).translate(0, 1.6, -0.075), HAIR),
];

/**
 * Mochila de estudiante (cuerpo y bolsillo), en el sistema de coordenadas de una persona de pie mirando a +z.
 * La comparten los peatones estudiantes y el personaje del jugador. `back` desplaza la mochila hacia atrás.
 */
export function backpackParts(back = 0) {
  return [
    new THREE.BoxGeometry(0.3, 0.38, 0.15).translate(0, 1.27, -0.2 - back),
    new THREE.BoxGeometry(0.24, 0.14, 0.05).translate(0, 1.15, -0.29 - back),
  ];
}

/** Las cuatro siluetas. El orden importa: es el índice de `SILHOUETTES`. */
function buildSilhouettes() {
  const casual = [...baseBody({ legPart: BOTTOM, legR: 0.08, torsoW: 1 }), shortHair()];
  const skirt = [
    ...baseBody({ legPart: LEGWEAR, legR: 0.068, torsoW: 0.9 }),
    piece(new THREE.CylinderGeometry(0.17, 0.29, 0.44, 12, 1, true).scale(1, 1, 0.95).translate(0, 0.77, 0), BOTTOM),
    ...longHair(),
  ];
  const coat = [
    ...baseBody({ legPart: BOTTOM, legR: 0.08, torsoW: 1.04 }),
    piece(new THREE.CylinderGeometry(0.22, 0.28, 0.78, 12, 1, true).scale(1, 1, 0.75).translate(0, 0.98, 0), TOP),
    piece(new THREE.TorusGeometry(0.085, 0.042, 5, 10).rotateX(Math.PI / 2).scale(1, 1, 0.85).translate(0, 1.55, 0.005), ACCENT),
    shortHair(),
  ];
  const student = [
    ...baseBody({ legPart: BOTTOM, legR: 0.078, torsoW: 0.96 }),
    ...backpackParts().map((g) => piece(g, ACCENT)),
    shortHair(),
  ];
  return [casual, skirt, coat, student].map((p) => {
    const g = mergeGeometries(p, false)!;
    p.forEach((x) => x.dispose());
    return g;
  });
}

// Paletas (sRGB). Pensadas para Salamanca en invierno: abrigos oscuros, camel, granate, vaqueros.
const P = {
  skin: ['#f1c9a5', '#e0ac85', '#c68863', '#8d5a3b', '#f5d6bd', '#b97a55', '#6b4430', '#e8bf98'],
  hair: ['#1c1612', '#2b1d14', '#4a3221', '#6b4a2e', '#a77c4a', '#d1b07a', '#8f8a84', '#c9c4bc', '#7a3b22'],
  tops: ['#3b5b8c', '#b23a2f', '#e8e2d4', '#2f2f33', '#7c8b5a', '#d9a227', '#6d4c7d', '#c56f3d', '#4f8f8a', '#9b9fa6', '#f2efe8', '#1f2b3d'],
  coats: ['#2a2d33', '#3a4152', '#5c4433', '#b08a5a', '#6b2730', '#4b5a3c', '#7d7f83', '#1f2b3d', '#8a5a3c'],
  trousers: ['#2b3444', '#1f1f22', '#5a4a3a', '#3d4f6b', '#7a6e5f', '#28323a', '#3e5677', '#2f4260', '#55606b'],
  skirts: ['#2b2b30', '#6b2730', '#3b4a6b', '#7a6e5f', '#a33a3a', '#4b5a3c', '#c9b79a'],
  tights: ['#1e1e22', '#2e2a2b', '#3a3330', '#5a4a42'],
  shoes: ['#1a1a1a', '#3a2a20', '#5a3a24', '#e8e6e0', '#6b6f75', '#2b2b2b'],
  accent: ['#b23a2f', '#d9a227', '#3b5b8c', '#4f8f8a', '#e8e2d4', '#6d4c7d', '#c56f3d', '#2f2f33', '#7a2430'],
};

/** Reparto de siluetas: vaqueros/pantalón, falda, abrigo largo, estudiante con mochila. */
const MIX = [0.32, 0.3, 0.22, 0.16];

const hex = (c: string) => parseInt(c.slice(1), 16);

const SHADER_HEAD = /* glsl */ `
attribute vec2 aTag;
attribute vec2 aAnim;
#ifdef PEOPLE_COLOR
attribute vec4 aColA;
attribute vec4 aColB;
varying vec3 vTint;
varying vec3 vLocal;
varying float vPart;
varying float vPattern;
vec3 hexToLinear(float f) {
  float r = floor(f / 65536.0);
  float g = floor((f - r * 65536.0) / 256.0);
  float b = f - r * 65536.0 - g * 256.0;
  return pow(vec3(r, g, b) / 255.0, vec3(2.2));
}
#endif
float limbAngle() {
  float s = sin(aAnim.x) * aAnim.y;
  float limb = aTag.y;
  if (limb < 0.5) return 0.0;
  if (limb < 1.5) return s;
  if (limb < 2.5) return -s;
  if (limb < 3.5) return -s * 0.8;
  return s * 0.8;
}
vec3 rotX(vec3 v, float a) {
  float c = cos(a), s = sin(a);
  return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
`;

const SHADER_FRAG_HEAD = /* glsl */ `
varying vec3 vTint;
varying vec3 vLocal;
varying float vPart;
varying float vPattern;
float peopleHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
`;

const SHADER_FRAG = /* glsl */ `
{
  vec3 c = vTint;
  float part = floor(vPart + 0.5);
  float pat = floor(vPattern + 0.5);
  vec3 lp = vLocal;
  if (part == ${TOP}.0) {
    float around = atan(lp.x, lp.z); // coordenada horizontal alrededor del cuerpo
    if (pat == ${STRIPES}.0) c = mix(c, vec3(0.86, 0.85, 0.82), step(0.5, fract(lp.y * 15.0)) * 0.8);
    else if (pat == ${CHECKS}.0) {
      float h = step(0.5, fract(lp.y * 9.0)), v = step(0.5, fract(around * 2.6));
      c *= 0.62 + 0.24 * h + 0.24 * v;
    } else if (pat == ${KNIT}.0) c *= 0.93 + 0.07 * sin(around * 28.0) * sin(lp.y * 55.0);
    else if (pat == ${COAT}.0 && lp.z > 0.0) {
      float line = 1.0 - smoothstep(0.008, 0.014, abs(lp.x));
      float btn = 1.0 - smoothstep(0.012, 0.018, length(vec2(lp.x, fract(lp.y * 7.0) - 0.5) * vec2(1.0, 1.0 / 7.0)));
      c *= 1.0 - 0.35 * line * step(0.62, lp.y) * step(lp.y, 1.45);
      c = mix(c, vec3(0.05), btn * step(0.75, lp.y) * step(lp.y, 1.4));
    }
  } else if (part == ${SKIN}.0 && lp.y > 1.66 && lp.z > 0.07) {
    // ojos y cejas
    vec2 e = vec2(abs(lp.x) - 0.042, lp.y - 1.735);
    c = mix(c, vec3(0.04), 1.0 - smoothstep(0.012, 0.018, length(e)));
    vec2 b = vec2(abs(lp.x) - 0.043, (lp.y - 1.77) * 3.0);
    c = mix(c, c * 0.45, (1.0 - smoothstep(0.02, 0.03, length(b))) * 0.8);
  } else if (part == ${HAIR}.0) {
    c *= 0.85 + 0.15 * sin(atan(lp.x, lp.z) * 30.0 + lp.y * 40.0);
  }
  // grano de tela y oclusión barata: los pies y la parte baja un poco más oscuros
  if (part != ${SKIN}.0) c *= 0.97 + 0.06 * peopleHash(floor(lp * 60.0));
  c *= mix(0.72, 1.0, smoothstep(0.0, 0.55, lp.y));
  diffuseColor.rgb *= c;
}
`;

function animateVertex(shader: THREE.WebGLProgramParametersWithUniforms, withColor: boolean) {
  shader.vertexShader = (withColor ? '#define PEOPLE_COLOR\n' : '') + shader.vertexShader
    .replace('#include <common>', `#include <common>\n${SHADER_HEAD}`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nobjectNormal = rotX(objectNormal, limbAngle());`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float a = limbAngle();
  ${withColor ? `
  vLocal = transformed;
  vPart = aTag.x;
  vPattern = aColB.w;
  float slot = aTag.x;
  vTint = hexToLinear(slot < 0.5 ? aColA.x : slot < 1.5 ? aColA.y : slot < 2.5 ? aColA.z : slot < 3.5 ? aColA.w
    : slot < 4.5 ? aColB.x : slot < 5.5 ? aColB.y : aColB.z);` : ''}
  if (a != 0.0) {
    float py = aTag.y < 2.5 ? ${HIP_Y.toFixed(3)} : ${SHOULDER_Y.toFixed(3)};
    transformed = rotX(transformed - vec3(0.0, py, 0.0), a) + vec3(0.0, py, 0.0);
  }
}`);
}

function peopleMaterials() {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    animateVertex(shader, true);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHADER_FRAG_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${SHADER_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'salmantica-people-1';
  // la sombra también mueve brazos y piernas
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => animateVertex(shader, false);
  depth.customProgramCacheKey = () => 'salmantica-people-depth-1';
  return { mat, depth };
}

interface Walker {
  e: Edge;
  t: number;
  v: number;
  off: number; // desplazamiento lateral (acera)
  phase: number;
  yaw: number;
  x: number;
  z: number;
  h: number; // escala de altura
  w: number; // complexión (escala horizontal)
  k: number; // silueta
  j: number; // índice dentro de su InstancedMesh
  push: number; // apartamiento lateral extra (se ha quitado de en medio de un coche)
  scare: number; // segundos que se queda parado tras el susto
}

/** El coche del jugador, para que los peatones se aparten de su trayectoria. */
export interface Threat { x: number; z: number; vx: number; vz: number; yaw: number }

/** Peatones que pasean por aceras, calles peatonales y plazas. */
export class Crowd {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private anim: THREE.InstancedBufferAttribute[] = [];
  /** Colores de cada persona (8 floats) y los atributos que el shader lee, compactados por frame. */
  private colors: Float32Array[] = [];
  private colAttr: THREE.InstancedBufferAttribute[][] = [];
  /** Ranura que ocupa cada persona en el frame anterior (-1: no se dibujó). */
  private slot: Int32Array = new Int32Array(0);
  private people: Walker[] = [];
  private rnd = rng(7);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private g: Graph, count: number) {
    const r = this.rnd;
    const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
    const silhouette = () => {
      let x = r();
      for (let k = 0; k < MIX.length; k++) if ((x -= MIX[k]) < 0) return k;
      return 0;
    };

    // Primero se reparte la gente por las calles y se elige su silueta, para dimensionar cada malla
    const sizes = [0, 0, 0, 0];
    for (const e of g.randomEdges(count, r)) {
      const car = CAR_ROADS.has(e.kind);
      const sideSign = r() < 0.5 ? -1 : 1;
      const off = car ? sideSign * (e.w / 2 + 1.1 + r() * 1.4) : (r() - 0.5) * e.w * 0.7;
      const k = silhouette();
      this.people.push({
        e, t: r() * e.len, v: 1.0 + r() * 0.6, off, phase: r() * 10, yaw: 0, x: 0, z: 0,
        h: 0.9 + r() * 0.18, w: 0.92 + r() * 0.18, k, j: sizes[k]++, push: 0, scare: 0,
      });
    }

    const { mat, depth } = peopleMaterials();
    const geos = buildSilhouettes();
    const colA = sizes.map((n) => new Float32Array(Math.max(1, n) * 4));
    const colB = sizes.map((n) => new Float32Array(Math.max(1, n) * 4));
    for (const w of this.people) {
      const a = colA[w.k], b = colB[w.k], o = w.j * 4;
      const skin = pick(P.skin);
      const oldish = w.k === 2 && r() < 0.45;
      a[o + SKIN] = hex(skin);
      a[o + TOP] = hex(w.k === 2 ? pick(P.coats) : pick(P.tops));
      a[o + BOTTOM] = hex(w.k === 1 ? pick(P.skirts) : pick(P.trousers));
      a[o + SHOES] = hex(pick(P.shoes));
      b[o + HAIR - 4] = hex(oldish ? pick(P.hair.slice(6, 8)) : pick(P.hair));
      b[o + ACCENT - 4] = hex(pick(P.accent));
      b[o + LEGWEAR - 4] = hex(r() < 0.3 ? skin : pick(P.tights));
      b[o + 3] = w.k === 2 ? COAT : w.k === 1 ? pick([PLAIN, PLAIN, PLAIN, STRIPES, KNIT]) : pick([PLAIN, PLAIN, PLAIN, STRIPES, CHECKS, KNIT]);
    }

    this.slot = new Int32Array(this.people.length).fill(-1);
    this.colors = this.people.map((w) => {
      const o = w.j * 4;
      return Float32Array.from([...colA[w.k].subarray(o, o + 4), ...colB[w.k].subarray(o, o + 4)]);
    });
    geos.forEach((geo, k) => {
      const n = Math.max(1, sizes[k]);
      const ca = new THREE.InstancedBufferAttribute(colA[k], 4), cb = new THREE.InstancedBufferAttribute(colB[k], 4);
      ca.setUsage(THREE.DynamicDrawUsage);
      cb.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aColA', ca);
      geo.setAttribute('aColB', cb);
      this.colAttr.push([ca, cb]);
      const anim = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
      anim.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aAnim', anim);
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.customDepthMaterial = depth;
      im.castShadow = true;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = sizes[k];
      im.name = `people-${k}`;
      this.meshes.push(im);
      this.anim.push(anim);
      this.group.add(im);
    });
  }

  get count() { return this.people.length; }

  /** Empuja al personaje fuera de los peatones (cuerpos de radio `r` sumados). */
  blockWalker(p: THREE.Vector3, r = 0.7) {
    for (const w of this.people) {
      const dx = p.x - w.x, dz = p.z - w.z;
      if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      p.x = w.x + (dx / d) * r;
      p.z = w.z + (dz / d) * r;
    }
  }

  /**
   * `car` es el coche del jugador si va conduciendo: quien esté en su camino se aparta de un salto.
   * `view` limita lo que se dibuja a las personas a menos de `r` m de (x, z): de lejos no se
   * distinguen y cada una cuesta unos 2.500 vértices (dos veces, con su sombra). Todas siguen
   * andando aunque no se dibujen.
   */
  update(dt: number, player: THREE.Vector3, car?: Threat | null, view?: { x: number; z: number; r: number }) {
    const carV = car ? Math.hypot(car.vx, car.vz) : 0;
    const used = [0, 0, 0, 0];
    let moved = false;
    for (let wi = 0; wi < this.people.length; wi++) {
      const w = this.people[wi];
      // se aparta un poco si el jugador está encima
      const dpx = w.x - player.x, dpz = w.z - player.z;
      const near = dpx * dpx + dpz * dpz < 1.2;
      w.scare = Math.max(0, w.scare - dt);
      const speed = w.scare > 0 ? 0 : near ? w.v * 0.3 : w.v;
      w.t += speed * dt;
      while (w.t >= w.e.len) {
        const n = this.g.next(w.e, this.rnd());
        if (!n) { w.t = w.e.len; w.v = -Math.abs(w.v); break; }
        w.t -= w.e.len;
        // al cambiar de tipo de vía, recalcula la acera
        if (CAR_ROADS.has(n.kind) !== CAR_ROADS.has(w.e.kind)) {
          w.off = CAR_ROADS.has(n.kind) ? Math.sign(w.off || 1) * (n.w / 2 + 1.6) : (this.rnd() - 0.5) * n.w * 0.6;
        }
        w.e = n;
      }
      if (w.v < 0) { // callejón sin salida: media vuelta
        const back = this.g.out[w.e.to].find((o) => o.to === w.e.from);
        if (back) { w.e = back; w.t = 0; }
        w.v = Math.abs(w.v);
      }
      const a = this.g.nodes[w.e.from], b = this.g.nodes[w.e.to];
      const dx = (b.x - a.x) / w.e.len, dz = (b.z - a.z) / w.e.len;
      if (car && carV > 2) this.dodge(w, car, carV, dx, dz, dt);
      else if (w.push !== 0) w.push -= Math.sign(w.push) * Math.min(Math.abs(w.push), dt * 0.6); // vuelve a su acera
      const k = w.t / w.e.len;
      const off = w.off + w.push;
      w.x = a.x + (b.x - a.x) * k - dz * off;
      w.z = a.z + (b.z - a.z) * k + dx * off;
      let d = Math.atan2(dx, dz) - w.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      w.yaw += d * Math.min(1, dt * 6);

      // la fase se mantiene acotada para no perder precisión en el shader
      w.phase = (w.phase + dt * speed * 5.2) % (Math.PI * 2);
      const bob = Math.abs(Math.cos(w.phase)) * 0.035;
      this.q.setFromAxisAngle(this.up, w.yaw);
      this.p.set(w.x, surfaceY(w.x, w.z) + bob + 0.1, w.z);
      this.s.set(w.h * w.w, w.h, w.h * w.w);
      if (view && (w.x - view.x) ** 2 + (w.z - view.z) ** 2 > view.r * view.r) {
        if (this.slot[wi] !== -1) { this.slot[wi] = -1; moved = true; }
        continue;
      }
      const j = used[w.k]++;
      if (this.slot[wi] !== j) {
        // cambia de ranura: sus colores van con ella
        this.slot[wi] = j;
        moved = true;
        const c = this.colors[wi];
        (this.colAttr[w.k][0].array as Float32Array).set(c.subarray(0, 4), j * 4);
        (this.colAttr[w.k][1].array as Float32Array).set(c.subarray(4, 8), j * 4);
      }
      this.m.compose(this.p, this.q, this.s);
      this.meshes[w.k].setMatrixAt(j, this.m);
      const arr = this.anim[w.k].array as Float32Array;
      arr[j * 2] = w.phase;
      arr[j * 2 + 1] = 0.55 * Math.min(1, speed);
    }
    for (let k = 0; k < this.meshes.length; k++) {
      this.meshes[k].count = used[k];
      this.meshes[k].instanceMatrix.needsUpdate = true;
      this.anim[k].needsUpdate = true;
      if (moved) { this.colAttr[k][0].needsUpdate = true; this.colAttr[k][1].needsUpdate = true; }
    }
  }

  /**
   * Si el coche viene hacia el peatón (en el próximo segundo y pico, a menos de 2,2 m de su trayectoria),
   * el peatón salta hacia el lado del que ya estaba y se queda parado un momento. Nunca se le atropella:
   * si aun así llega a tocarlo, se le desplaza fuera del coche.
   */
  private dodge(w: Walker, car: Threat, carV: number, dx: number, dz: number, dt: number) {
    const rx = w.x - car.x, rz = w.z - car.z;
    if (rx * rx + rz * rz > 900) {
      if (w.push !== 0) w.push -= Math.sign(w.push) * Math.min(Math.abs(w.push), dt * 0.6);
      return;
    }
    const ux = car.vx / carV, uz = car.vz / carV;
    const ahead = rx * ux + rz * uz;
    const lateral = rx * uz - rz * ux; // a qué lado de la trayectoria está (sobre el eje (uz, -ux))
    let px = 0, pz = 0;
    if (ahead > -2 && ahead < carV * 1.3 + 3 && Math.abs(lateral) < 2.2) {
      const side = lateral >= 0 ? 1 : -1;
      px = uz * side * 4.5; pz = -ux * side * 4.5; // 4,5 m/s: un salto rápido
      w.scare = 0.8;
    }
    // contacto directo con la carrocería (dos círculos, como en la física del coche)
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    for (const kk of [1.25, -1.25]) {
      const ox = w.x - (car.x + fx * kk), oz = w.z - (car.z + fz * kk);
      const d2 = ox * ox + oz * oz;
      if (d2 < 1.6 * 1.6 && d2 > 1e-6) {
        const d = Math.sqrt(d2), s = (1.6 - d) / dt;
        px += (ox / d) * s; pz += (oz / d) * s;
        w.scare = 0.8;
      }
    }
    if (px === 0 && pz === 0) {
      if (w.push !== 0) w.push -= Math.sign(w.push) * Math.min(Math.abs(w.push), dt * 0.6);
      return;
    }
    // se reparte entre "a lo largo de su camino" y "hacia el lado"
    w.t = Math.max(0, Math.min(w.e.len, w.t + (px * dx + pz * dz) * dt));
    w.push = Math.max(-6, Math.min(6, w.push + (-px * dz + pz * dx) * dt));
  }
}
