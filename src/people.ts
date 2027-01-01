import * as THREE from 'three';
import { lit } from './light';
import { JOINTS, PHASE_PER_M, crowdGeometry, gait, thin, type Garment, type HumanStyle } from './human';
import { CAR_ROADS } from './roads';
import { surfaceY } from './terrain';
import type { Edge, Graph } from './network';
import type { Collider } from './physics';
import type { Sight } from './sight';
import { HIT_SPEED, MASS_RATIO, closingSpeed, headingOf, limbPose, modelOrigin, standingBody, stepBody, strike, type Body } from './knockdown';

/**
 * Peatones con seis siluetas (human.ts), siete colores por persona y estampados procedurales.
 *
 * Rendimiento: una InstancedMesh por silueta y nivel de detalle (de lejos, una malla mucho más sencilla) y un
 * único material compartido. Brazos y piernas se balancean en el vertex shader a partir de la fase de
 * cada peatón, así que la CPU solo escribe una matriz y tres números por persona y fotograma (fase, amplitud
 * del balanceo y apertura de brazos y piernas, que usan los atropellados al salir volando y al quedar tendidos).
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
const SLOT: Record<Garment, number> = { skin: SKIN, top: TOP, bottom: BOTTOM, skirt: BOTTOM, shoes: SHOES, hair: HAIR, accent: ACCENT, legs: LEGWEAR, eye: SKIN, dark: SHOES, lip: SKIN };

// Estampados de la prenda de arriba
const PLAIN = 0, STRIPES = 1, CHECKS = 2, KNIT = 3, COAT = 4;

/** Las siluetas. El orden importa: 1 lleva falda, 2 y 5 abrigo. */
const STYLES: HumanStyle[] = [
  { build: 'ancho', top: 'cazadora', bottom: 'pantalon', hair: 'corto' },
  { build: 'fino', top: 'jersey', bottom: 'falda', hair: 'largo' },
  { build: 'ancho', top: 'abrigo', bottom: 'pantalon', hair: 'corto', scarf: true },
  { build: 'ancho', top: 'jersey', bottom: 'pantalon', hair: 'corto', backpack: true },
  { build: 'fino', top: 'cazadora', bottom: 'pantalon', hair: 'recogido' },
  { build: 'fino', top: 'abrigo', bottom: 'pantalon', hair: 'largo' },
];
const isCoat = (k: number) => STYLES[k].top === 'abrigo';
/** Detalle de cerca y de lejos, y distancia (m) a la que se cambia de uno a otro. */
const DETAIL = [2.8, 5.6], NEAR = 28;
/** A más de FAR m una persona mide 15 píxeles o menos: basta la malla de lejos con los vértices juntados cada FAR_CELL m. */
const FAR = 60, FAR_CELL = 0.09, LODS = DETAIL.length + 1;
/** Lo que se le da a quien va a pie para que quepan su sombra y sus brazos (m). */
const ROOM = 3.5;
/** Lo que se dibuja: quienes estén a menos de `r` m de (x, z) y, con `sight`, los que la cámara puede ver. */
export interface Shown { x: number; z: number; r: number; sight?: Sight }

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

/** Reparto de siluetas, en el orden de `STYLES`. */
const MIX = [0.24, 0.12, 0.13, 0.14, 0.23, 0.14];

const hex = (c: string) => parseInt(c.slice(1), 16);

const v3 = (p: readonly number[]) => `vec3(${p.map((n) => n.toFixed(4)).join(', ')})`;
const SHADER_HEAD = /* glsl */ `
attribute vec4 aTag;
attribute vec3 aAnim;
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
vec3 rotX(vec3 v, float a) {
  float c = cos(a), s = sin(a);
  return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
vec3 rotZ(vec3 v, float a) {
  float c = cos(a), s = sin(a);
  return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
}
// dobla la rodilla o el codo y balancea la extremidad entera; los pesos funden las articulaciones
void poseLimb(inout vec3 p, inout vec3 n) {
  if (aTag.y < 0.5) return;
  bool leg = aTag.y < 2.5;
  float sg = (aTag.y < 1.5 || (aTag.y > 2.5 && aTag.y < 3.5)) ? 1.0 : -1.0, amp = aAnim.y, s = sin(aAnim.x) * amp * sg;
  float a = leg ? s : -s * 0.8;
  float sp = sg * aAnim.z * (leg ? 0.35 : 1.3);
  float bend = leg ? amp * (0.12 + 1.15 * max(0.0, -cos(aAnim.x) * sg)) : -(0.22 + 0.9 * amp * amp + 0.2 * amp);
  vec3 top = leg ? ${v3(JOINTS.hip)} : ${v3(JOINTS.shoulder)}, mid = leg ? ${v3(JOINTS.knee)} : ${v3(JOINTS.elbow)};
  top.x *= sg; mid.x *= sg;
  vec3 q = mix(p, rotX(p - mid, bend) + mid, aTag.w);
  p = mix(p, rotZ(rotX(q - top, a), sp) + top, aTag.z);
  n = rotZ(rotX(n, (a + bend * aTag.w) * aTag.z), sp * aTag.z);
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
  } else if (part == ${SKIN}.0 && lp.y > 1.55 && lp.z > 0.045) {
    // ojos, cejas y labios
    vec2 e = vec2(abs(lp.x) - 0.031, lp.y - 1.648);
    c = mix(c, vec3(0.78, 0.75, 0.72), 1.0 - smoothstep(0.75, 1.1, length(e / vec2(0.013, 0.0065))));
    c = mix(c, vec3(0.035), 1.0 - smoothstep(0.0045, 0.0062, length(e)));
    vec2 b = vec2(abs(lp.x) - 0.031, (lp.y - 1.6695) * 3.2);
    c = mix(c, c * 0.35, (1.0 - smoothstep(0.014, 0.02, length(b))) * 0.85);
    c = mix(c, vec3(0.42, 0.14, 0.11), (1.0 - smoothstep(0.7, 1.2, length(vec2(lp.x / 0.022, (lp.y - 1.5795) / 0.0085)))) * 0.6);
  } else if (part == ${HAIR}.0) {
    c *= 0.85 + 0.15 * sin(atan(lp.x, lp.z) * 30.0 + lp.y * 40.0);
  }
  // grano de tela y oclusión barata: los pies y la parte baja un poco más oscuros
  if (part != ${SKIN}.0) c *= 0.97 + 0.06 * peopleHash(floor(lp * 60.0));
  if (part == ${TOP}.0 && abs(lp.x) > 0.24 && lp.y < 0.985) c *= 0.7;
  c *= mix(0.78, 1.0, smoothstep(0.0, 0.5, lp.y));
  diffuseColor.rgb *= c;
}
`;

function animateVertex(shader: THREE.WebGLProgramParametersWithUniforms, withColor: boolean) {
  shader.vertexShader = (withColor ? '#define PEOPLE_COLOR\n' : '') + shader.vertexShader
    .replace('#include <common>', `#include <common>\n${SHADER_HEAD}`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n{ vec3 p = position; poseLimb(p, objectNormal); }`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 unused = vec3(0.0, 1.0, 0.0);
  ${withColor ? `
  vLocal = transformed;
  vPart = aTag.x;
  vPattern = aColB.w;
  float slot = aTag.x;
  vTint = hexToLinear(slot < 0.5 ? aColA.x : slot < 1.5 ? aColA.y : slot < 2.5 ? aColA.z : slot < 3.5 ? aColA.w
    : slot < 4.5 ? aColB.x : slot < 5.5 ? aColB.y : aColB.z);` : ''}
  poseLimb(transformed, unused);
}`);
}

export function peopleMaterials() {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    lit(shader);
    animateVertex(shader, true);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHADER_FRAG_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${SHADER_FRAG}`);
  };
  mat.customProgramCacheKey = () => 'salmantica-people-3';
  // la sombra también mueve brazos y piernas
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => animateVertex(shader, false);
  depth.customProgramCacheKey = () => 'salmantica-people-depth-3';
  return { mat, depth };
}

/**
 * Velocidad (m/s) con la que un peatón se quita de en medio. Con un paso rápido, al que pillas centrado casi
 * nunca le da tiempo y al que ibas a rozar, a menudo sí. A 4,5 m/s se libraban ocho de cada diez.
 */
const DODGE = 2.6;

const GROUP = 3, CARS_TURN = 9; // s que entra gente en un paso sin semáforo, y s que se deja luego a los coches
const PATIENCE = 25; // s esperando para cruzar antes de irse por otro lado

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
  react: number; // segundos que tarda en reaccionar al ver venir un coche
  alert: number; // tiempo que lleva viéndolo venir
  rx: number; // lo que le falta para llegar a su línea al cambiar de tramo: lo recorre andando, sin saltos
  rz: number;
  next: Edge | null; // por dónde va a seguir, mientras espera para cruzar
  wait: number; // segundos esperando en el bordillo
  body: Body | null; // atropellado: lo mueve la física hasta que se levanta
}

/** El coche del jugador, para que los peatones se aparten de su trayectoria (o se lleven el golpe). */
export interface Threat {
  x: number; z: number; vx: number; vz: number; yaw: number; y?: number;
  /** Centros de los círculos de su carrocería a lo largo del eje, y radio. */
  ks?: readonly number[]; r?: number;
}

/** Atropellos de este fotograma: cuántos y la velocidad del golpe más fuerte (m/s). */
export interface Hits { count: number; speed: number; dv: number }

/** Desplazamiento lateral con el que se anda por un tramo: por una de sus aceras o, si es peatonal, por donde sea. */
function lateral(e: Edge, r: () => number, prefer = r() < 0.5 ? -1 : 1) {
  if (!CAR_ROADS.has(e.kind)) return (r() - 0.5) * e.w * 0.7;
  const side = !((e.sides ?? 3) & (prefer > 0 ? 1 : 2)) && e.sides ? -prefer : prefer;
  return side * (e.w / 2 + 1.1 + r() * 1.4);
}

/** Peatones que pasean por aceras, calles peatonales y plazas. */
/** Cuerpos de los peatones: cada silueta con cada nivel de detalle. Tardan, así que los hace otro hilo mientras se descarga la ciudad. */
export const crowdBodies = () => STYLES.flatMap((style) => {
  const [full, half] = DETAIL.map((detail) => crowdGeometry(style, detail, SLOT));
  return [full, half, thin(half, FAR_CELL)];
});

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
  private o = new THREE.Vector3();
  private used: number[] = STYLES.flatMap(() => Array<number>(LODS).fill(0));
  /** Fachadas y pretiles contra los que rebotan los atropellados. */
  collider?: Collider;
  /** Atropellos del último `update` (el coche los nota: frena un poco y se sacude). */
  readonly hits: Hits = { count: 0, speed: 0, dv: 0 };
  /** Tramos cerca del jugador donde reaparece quien se queda atrás, y desde dónde se calcularon. */
  private readonly fresh = { x: Infinity, z: 0, edges: [] as Edge[] };
  /** Atropellos desde que empezó la partida. */
  totalHits = 0;

  constructor(private g: Graph, count: number, bodies = crowdBodies()) {
    const r = this.rnd;
    const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
    const silhouette = () => {
      let x = r();
      for (let k = 0; k < MIX.length; k++) if ((x -= MIX[k]) < 0) return k;
      return 0;
    };

    // Primero se reparte la gente por las calles y se elige su silueta, para dimensionar cada malla
    const sizes = STYLES.map(() => 0);
    for (const e of g.randomEdges(count, r).filter((q) => q.sides !== 0 && q.kind !== 'cebra')) {
      const off = lateral(e, r);
      const k = silhouette();
      this.people.push({
        e, t: r() * e.len, v: 1.0 + r() * 0.6, off, phase: r() * 10, yaw: 0, x: 0, z: 0,
        h: (STYLES[k].build === 'fino' ? 0.88 : 0.94) + r() * 0.12, w: 0.95 + r() * 0.13, k, j: sizes[k]++, push: 0, scare: 0,
        // la mayoría tarda entre 0,3 y 0,9 s en reaccionar; uno de cada cuatro va distraído (el móvil) y no lo ve
        react: r() < 0.25 ? 1.4 + r() * 0.6 : 0.3 + r() * 0.6, alert: 0, rx: 0, rz: 0, next: null, wait: 0, body: null,
      });
    }

    const { mat, depth } = peopleMaterials();
    const colA = sizes.map((n) => new Float32Array(Math.max(1, n) * 4));
    const colB = sizes.map((n) => new Float32Array(Math.max(1, n) * 4));
    for (const w of this.people) {
      const a = colA[w.k], b = colB[w.k], o = w.j * 4;
      const skin = pick(P.skin);
      const oldish = isCoat(w.k) && r() < 0.45;
      a[o + SKIN] = hex(skin);
      a[o + TOP] = hex(isCoat(w.k) ? pick(P.coats) : pick(P.tops));
      a[o + BOTTOM] = hex(w.k === 1 ? pick(P.skirts) : pick(P.trousers));
      a[o + SHOES] = hex(pick(P.shoes));
      b[o + HAIR - 4] = hex(oldish ? pick(P.hair.slice(6, 8)) : pick(P.hair));
      b[o + ACCENT - 4] = hex(pick(P.accent));
      b[o + LEGWEAR - 4] = hex(r() < 0.3 ? skin : pick(P.tights));
      b[o + 3] = isCoat(w.k) ? COAT : w.k === 1 ? pick([PLAIN, PLAIN, PLAIN, STRIPES, KNIT]) : pick([PLAIN, PLAIN, PLAIN, STRIPES, CHECKS, KNIT]);
    }

    this.slot = new Int32Array(this.people.length).fill(-1);
    this.colors = this.people.map((w) => {
      const o = w.j * 4;
      return Float32Array.from([...colA[w.k].subarray(o, o + 4), ...colB[w.k].subarray(o, o + 4)]);
    });
    STYLES.forEach((_, k) => bodies.slice(k * LODS, (k + 1) * LODS).forEach((geo, lod) => {
      const n = Math.max(1, sizes[k]);
      const attr = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      const ca = attr(4), cb = attr(4), anim = attr(3);
      geo.setAttribute('aColA', ca);
      geo.setAttribute('aColB', cb);
      geo.setAttribute('aAnim', anim);
      this.colAttr.push([ca, cb]);
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.customDepthMaterial = depth;
      im.castShadow = true;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      im.name = `people-${k}-${lod}`;
      this.meshes.push(im);
      this.anim.push(anim);
      this.group.add(im);
    }));
  }

  get count() { return this.people.length; }

  /** ¿Puede empezar a cruzar quien tarda `secs` en llegar al otro lado de un paso con ese semáforo? (lo conecta main) */
  light: (sig: NonNullable<Edge['sig']>, secs: number) => boolean = () => true;
  /** ¿Llega algún coche a ese punto sin tiempo de parar? (lo conecta main con el tráfico) */
  coming: (x: number, z: number) => boolean = () => false;
  private time = 0;
  /** Pasos sin semáforo: hasta cuándo sigue entrando gente. Cruzan en grupo y luego dejan pasar a los coches. */
  private readonly groups = new Map<number, number>();

  /** ¿Puede echar a andar por un paso de peatones? */
  private mayCross(e: Edge, w: Walker, car?: Threat | null) {
    const a = this.g.nodes[e.from], b = this.g.nodes[e.to], x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    if (car) {
      const v = Math.hypot(car.vx, car.vz), dx = x - car.x, dz = z - car.z;
      if (v > 2 && dx * car.vx + dz * car.vz > 0 && Math.hypot(dx, dz) < 6 + v * 1.8) return false;
    }
    if (e.sig) return this.light(e.sig, e.len / w.v) && !this.coming(x, z);
    const id = Math.min(e.from, e.to), until = this.groups.get(id) ?? -Infinity;
    if (this.time < until) return !this.coming(x, z);
    if (this.time < until + CARS_TURN || this.coming(x, z)) return false;
    this.groups.set(id, this.time + GROUP);
    return true;
  }

  /** Personas ante las que el tráfico frena: las que están a menos de `r` m de un punto. Quien cruza se ve de lejos. */
  hazards(x: number, z: number, r: number) {
    const out: { x: number; z: number; r: number }[] = [];
    for (const w of this.people) if (Math.abs(w.x - x) < r && Math.abs(w.z - z) < r) out.push({ x: w.x, z: w.z, r: w.e.kind === 'cebra' && !w.body ? 1.5 : 0.4 });
    return out;
  }

  /** Dónde está cada persona de pie. */
  get walkers(): readonly { x: number; z: number; body: unknown }[] { return this.people; }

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
   * `car` es el coche del jugador si va conduciendo: quien esté en su camino intenta apartarse de un salto, y
   * si no le da tiempo, sale volando. Los atropellos del fotograma quedan en `hits`.
   * `view` limita lo que se dibuja a las personas a menos de `r` m de (x, z): de lejos no se
   * distinguen y cada una cuesta sus vértices dos veces, con su sombra. Con `view.sight` tampoco se dibuja a quien
   * queda detrás de la cámara o de un edificio. Todas siguen andando aunque no se dibujen.
   */
  update(dt: number, player: THREE.Vector3, car?: Threat | null, view?: Shown) {
    const carV = car ? Math.hypot(car.vx, car.vz) : 0;
    if (view) this.follow(player);
    const used = this.used;
    used.fill(0);
    let moved = false;
    this.hits.count = this.hits.speed = this.hits.dv = 0;
    this.time += dt;
    let a0x = 0, a0z = 0;
    for (let wi = 0; wi < this.people.length; wi++) {
      const w = this.people[wi];
      if (w.body) {
        // tendido o por los aires: lo mueve la física, y el coche puede volver a darle
        if (car && carV > HIT_SPEED) this.contact(w, car);
        stepBody(w.body, dt, this.collider);
        if (w.body.phase === 'done') this.standUp(w);
        else {
          w.x = w.body.c.x; w.z = w.body.c.z;
          if (this.draw(wi, w, view, 0, 0)) moved = true;
          continue;
        }
      }
      // se aparta un poco si el jugador está encima
      const dpx = w.x - player.x, dpz = w.z - player.z;
      const near = dpx * dpx + dpz * dpz < 1.2;
      w.scare = Math.max(0, w.scare - dt);
      const speed = w.scare > 0 ? 0 : near ? w.v * 0.3 : w.v;
      w.t += speed * dt;
      const from = w.e;
      let halt = false;
      if (w.t >= w.e.len) { a0x = w.x - w.rx; a0z = w.z - w.rz; }
      while (w.t >= w.e.len) {
        // sigue por donde pueda continuar por su acera; si no hay, cruza
        let n = w.next ?? this.g.next(w.e, this.rnd());
        w.next = null;
        if (n?.kind === 'cebra' && w.e.kind !== 'cebra' && !this.mayCross(n, w, car)) {
          w.t = w.e.len;
          halt = true;
          if ((w.wait += dt) < PATIENCE) { w.next = n; break; }
          n = this.g.out[w.e.to].find((o) => o.to === w.e.from) ?? null; // se cansa y da la vuelta
        }
        w.wait = 0;
        for (let i = 0; i < 4 && n && CAR_ROADS.has(n.kind) && !((n.sides ?? 3) & (w.off >= 0 ? 1 : 2)); i++) n = this.g.next(w.e, this.rnd());
        if (!n) { w.t = w.e.len; w.v = -Math.abs(w.v); break; }
        w.t -= w.e.len;
        if (n.kind !== w.e.kind || n.w !== w.e.w || n.sides !== w.e.sides) w.off = lateral(n, this.rnd, Math.sign(w.off || 1));
        w.e = n;
      }
      if (w.v < 0) { // callejón sin salida: media vuelta
        const back = this.g.out[w.e.to].find((o) => o.to === w.e.from);
        if (back) { w.e = back; w.t = 0; w.off = -w.off; w.push = -w.push; }
        w.v = Math.abs(w.v);
      }
      const a = this.g.nodes[w.e.from], b = this.g.nodes[w.e.to];
      const dx = (b.x - a.x) / w.e.len, dz = (b.z - a.z) / w.e.len;
      if (car && carV > 2) this.dodge(w, car, carV, dx, dz, dt);
      else if (w.push !== 0) w.push -= Math.sign(w.push) * Math.min(Math.abs(w.push), dt * 0.6); // vuelve a su acera
      const k = w.t / w.e.len;
      const off = w.off + w.push, px = a.x + (b.x - a.x) * k - dz * off, pz = a.z + (b.z - a.z) * k + dx * off;
      if (w.e !== from) {
        // el tramo nuevo empieza un poco más allá (una esquina): va hasta él andando, sin dar un salto
        const jump = Math.hypot(a0x - px, a0z - pz);
        if (jump < 12) { w.rx += a0x - px; w.rz += a0z - pz; }
      }
      const rest = Math.hypot(w.rx, w.rz);
      if (rest > 0) { const q = Math.max(0, 1 - (dt * 1.1) / rest); w.rx *= q; w.rz *= q; }
      w.x = px + w.rx;
      w.z = pz + w.rz;
      let d = Math.atan2(dx, dz) - w.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      w.yaw += d * Math.min(1, dt * 6);

      if (w.body) { // le acaba de pillar el coche
        if (this.draw(wi, w, view, 0, 0)) moved = true;
        continue;
      }
      // la fase se mantiene acotada para no perder precisión en el shader
      const amp = halt ? 0 : 0.38 * Math.min(1, speed);
      if (amp > 0) w.phase = (w.phase + (dt * speed * PHASE_PER_M) / (amp * w.h)) % (Math.PI * 2);
      this.q.setFromAxisAngle(this.up, w.yaw);
      this.p.set(w.x, surfaceY(w.x, w.z) - gait(w.phase, amp).drop * w.h, w.z);
      if (this.draw(wi, w, view, w.phase, amp)) moved = true;
    }

    for (let k = 0; k < this.meshes.length; k++) {
      this.meshes[k].count = used[k];
      this.meshes[k].instanceMatrix.needsUpdate = true;
      this.anim[k].needsUpdate = true;
      if (moved) { this.colAttr[k][0].needsUpdate = true; this.colAttr[k][1].needsUpdate = true; }
    }
  }

  /** Trae a calles cercanas, pero fuera de la vista, a la gente que ha quedado lejos: así siempre hay ambiente. */
  private follow(p: THREE.Vector3) {
    const f = this.fresh;
    if ((p.x - f.x) ** 2 + (p.z - f.z) ** 2 > 50 * 50) {
      const jumped = (p.x - f.x) ** 2 + (p.z - f.z) ** 2 > 200 * 200; // acaba de llegar: se llena también lo cercano
      f.x = p.x; f.z = p.z;
      f.edges = this.g.randomEdges(160, this.rnd, { x: p.x, z: p.z, r0: jumped ? 6 : 95, r1: 200 }).filter((e) => e.sides !== 0 && e.kind !== 'cebra');
    }
    if (!f.edges.length) return;
    for (const w of this.people) {
      if (w.body || (w.x - p.x) ** 2 + (w.z - p.z) ** 2 < 230 * 230) continue;
      const e = f.edges[Math.floor(this.rnd() * f.edges.length)];
      w.e = e;
      w.t = this.rnd() * e.len;
      w.off = lateral(e, this.rnd);
      w.push = w.scare = w.alert = w.rx = w.rz = w.wait = 0;
      w.next = null;
    }
  }

  /**
   * Escribe la matriz y la animación de la persona `wi`. Andando usa `this.p` y `this.q` (ya calculados);
   * atropellada, su cuerpo. Devuelve true si ha cambiado de ranura (hay que subir los colores).
   */
  private draw(wi: number, w: Walker, view: Shown | undefined, phase: number, amp: number) {
    const d2 = view ? (w.x - view.x) ** 2 + (w.z - view.z) ** 2 : 0;
    const hidden = view && (d2 > view.r * view.r || !(view.sight?.spot(w.x, w.body ? w.body.c.y - 1 : surfaceY(w.x, w.z), w.z, 2.2, ROOM) ?? true));
    if (hidden) {
      if (this.slot[wi] === -1) return false;
      this.slot[wi] = -1;
      return true;
    }
    let spread = 0;
    if (w.body) {
      modelOrigin(w.body, this.p);
      this.q.copy(w.body.q);
      [phase, amp, spread] = limbPose(w.body);
    }
    let moved = false;
    const away = view?.sight?.away(w.x, w.z) ?? Math.sqrt(d2), mi = w.k * LODS + (away > FAR ? 2 : away > NEAR ? 1 : 0), j = this.used[mi]++, slot = mi * 10000 + j;
    if (this.slot[wi] !== slot) {
      // cambia de ranura o de nivel de detalle: sus colores van con ella
      this.slot[wi] = slot;
      moved = true;
      const c = this.colors[wi];
      (this.colAttr[mi][0].array as Float32Array).set(c.subarray(0, 4), j * 4);
      (this.colAttr[mi][1].array as Float32Array).set(c.subarray(4, 8), j * 4);
    }
    this.s.set(w.h * w.w, w.h, w.h * w.w);
    this.m.compose(this.p, this.q, this.s);
    this.meshes[mi].setMatrixAt(j, this.m);
    const arr = this.anim[mi].array as Float32Array;
    arr[j * 3] = phase;
    arr[j * 3 + 1] = amp;
    arr[j * 3 + 2] = spread;
    return moved;
  }

  /**
   * Si el coche le da con fuerza (más de `HIT_SPEED` hacia él), lo atropella. Devuelve el empuje (m/s) de un
   * roce suave, que solo lo aparta. La carrocería son dos círculos, como en la física del coche.
   */
  private contact(w: Walker, car: Threat): { px: number; pz: number } | null {
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const wy = w.body ? w.body.c.y : surfaceY(w.x, w.z);
    if (car.y !== undefined && Math.abs(wy - car.y - (w.body ? 0.5 : 0)) > 2) return null; // uno va por un puente y el otro por debajo
    const reach = car.r ?? 1.6;
    for (const kk of car.ks ?? [1.25, -1.25]) {
      const ox = w.x - (car.x + fx * kk), oz = w.z - (car.z + fz * kk);
      const d2 = ox * ox + oz * oz;
      if (d2 >= reach * reach || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = ox / d, nz = oz / d;
      const vn = closingSpeed(w.body, car.vx, car.vz, nx, nz); // lo rápido que llega el coche hasta él
      if (w.body?.touching) {
        // sigue pegado al coche desde el último golpe (encima del capó): el coche lo arrastra, no es otro atropello
        if (vn > 0) w.body.v.addScaledVector(this.o.set(nx, 0, nz), vn);
        w.body.c.x = w.x = w.x + nx * (reach - d);
        w.body.c.z = w.z = w.z + nz * (reach - d);
        return null;
      }
      if (vn > HIT_SPEED) {
        if (!w.body) w.body = standingBody(w.x, surfaceY(w.x, w.z), w.z, w.yaw, w.h);
        strike(w.body, car.vx, car.vz, nx, nz, vn, this.rnd);
        w.scare = 0;
        this.hits.count++;
        this.hits.speed = Math.max(this.hits.speed, vn);
        this.hits.dv += vn * MASS_RATIO;
        this.totalHits++;
        return null;
      }
      if (w.body) return null;
      return { px: nx * (reach - d), pz: nz * (reach - d) };
    }
    if (w.body) w.body.touching = false;
    return null;
  }

  /** Se ha levantado: vuelve a la acera más cercana y sigue paseando, algo más deprisa por el susto. */
  private standUp(w: Walker) {
    const b = w.body!;
    w.body = null;
    w.x = b.c.x; w.z = b.c.z;
    w.yaw = headingOf(b);
    const near = this.g.nearestEdge(w.x, w.z);
    if (!near) return;
    w.e = near.e;
    w.t = near.t;
    if (CAR_ROADS.has(near.e.kind)) w.off = lateral(near.e, this.rnd, Math.sign(near.side || 1));
    else w.off = Math.max(-near.e.w * 0.35, Math.min(near.e.w * 0.35, near.side));
    // `push` vuelve a cero a 0,6 m/s: echa a andar desde donde está hasta su sitio
    w.push = near.side - w.off;
    w.scare = 0.6;
    w.alert = w.rx = w.rz = w.wait = 0;
    w.next = null;
  }

  /**
   * Si el coche viene hacia el peatón (en el próximo segundo, a menos de 2,2 m de su trayectoria), el peatón
   * da unos pasos hacia el lado del que ya estaba y se queda parado un momento, pero no al instante: tarda lo que
   * tarde en reaccionar (`react`). Despacio o de refilón suele librarse; de frente y deprisa, casi nunca. Si el
   * coche le alcanza con fuerza, lo atropella; un roce lento solo lo aparta.
   */
  private dodge(w: Walker, car: Threat, carV: number, dx: number, dz: number, dt: number) {
    const rx = w.x - car.x, rz = w.z - car.z;
    if (rx * rx + rz * rz > 900) {
      w.alert = 0;
      if (w.push !== 0) w.push -= Math.sign(w.push) * Math.min(Math.abs(w.push), dt * 0.6);
      return;
    }
    const ux = car.vx / carV, uz = car.vz / carV;
    const ahead = rx * ux + rz * uz;
    const lateral = rx * uz - rz * ux; // a qué lado de la trayectoria está (sobre el eje (uz, -ux))
    let px = 0, pz = 0;
    if (ahead > -2 && ahead < carV + 2 && Math.abs(lateral) < 2.2) {
      w.alert += dt;
      if (w.alert >= w.react) {
        const side = lateral >= 0 ? 1 : -1;
        px = uz * side * DODGE; pz = -ux * side * DODGE;
        w.scare = 0.8;
      }
    } else w.alert = Math.max(0, w.alert - dt);
    const bump = this.contact(w, car);
    if (w.body) return;
    if (bump) {
      px += bump.px / dt; pz += bump.pz / dt;
      w.scare = 0.8;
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
