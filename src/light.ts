import * as THREE from 'three';
import { GROUND_MIN, GROUND_SPAN, ROOF_MAX, type SkyMap } from './skylight';

/**
 * Luz que comparten todos los materiales mates: la del cielo que llega a cada calle (skylight.ts), el sol en los cristales
 * y una niebla del color del cielo que hay detrás. Se cambia el programa base de three.js una sola vez, al cargar este
 * módulo, y vale para la ciudad, los coches y la gente.
 */

/** Sol de tarde desde el suroeste. */
export const SUN_DIR = new THREE.Vector3(-0.55, 0.55, 0.62).normalize();

const vec3 = (v: THREE.Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(', ')})`;
/** Color del cielo en una dirección, tal como sale en pantalla. */
export const SKY_GLSL = /* glsl */`
vec3 cielo(vec3 d) {
  vec3 c = mix(vec3(0.96, 0.82, 0.62), vec3(0.32, 0.55, 0.82), pow(max(d.y, 0.0), 0.55));
  float s = max(dot(d, ${vec3(SUN_DIR)}), 0.0);
  return c + vec3(1.0, 0.8, 0.5) * pow(s, 64.0) * 0.9 + vec3(1.0, 0.7, 0.4) * pow(s, 6.0) * 0.18;
}`;

const plain = () => { const t = new THREE.DataTexture(new Uint8Array([255, 0, 128, 255]), 1, 1); t.needsUpdate = true; return t; };
const uniforms = { skyMap: { value: plain() as THREE.Texture }, skyHalf: { value: 1 } };

/** Un material con `onBeforeCompile` propio tiene que llamar a esto en él. */
export function lit(shader: { uniforms: Record<string, THREE.IUniform> }) { Object.assign(shader.uniforms, uniforms); }
THREE.MeshLambertMaterial.prototype.onBeforeCompile = lit;

const lambert = THREE.ShaderLib.lambert;
const swap = (from: string, to: string) => {
  if (!lambert.fragmentShader.includes(from)) throw new Error(`three.js ha cambiado: falta ${from}`);
  lambert.fragmentShader = lambert.fragmentShader.replace(from, to);
};
swap('void main() {', /* glsl */`
uniform sampler2D skyMap;
uniform float skyHalf;
${SKY_GLSL}
void main() {
  mat3 toWorld = transpose(mat3(viewMatrix));
  vec3 ray = toWorld * -vViewPosition, here = cameraPosition + ray;`);
swap('#include <aomap_fragment>', /* glsl */`
  vec3 facing = toWorld * normal;
  // medio metro largo por delante del muro: lo que cuenta es la calle a la que da
  vec3 street = texture2D(skyMap, (here.xz + facing.xz * 1.6 + skyHalf) / (2.0 * skyHalf)).rgb;
  float height = here.y - (street.b * ${GROUND_SPAN}.0 + ${GROUND_MIN}.0);
  float open = mix(street.r, 1.0, smoothstep(0.0, 1.0, height / max(street.g * ${ROOF_MAX}.0, 1.0)));
  // lo que no llega del cielo rebota en la piedra de enfrente, más cálido
  reflectedLight.indirectDiffuse *= mix(vec3(0.44, 0.37, 0.30), vec3(1.06), open);
#ifdef VIDRIO
  {
    // los cristales son lo oscuro y azulado, de la lámina de huecos o pintado a mano en los monumentos
  #ifdef USE_MAP
    vec3 tex = texture2D(map, vMapUv).rgb;
    float pane = smoothstep(0.002, 0.012, tex.b - tex.r) * (1.0 - smoothstep(0.45, 0.8, tex.g));
  #else
    float pane = smoothstep(0.008, 0.02, vColor.b - vColor.r) * (1.0 - smoothstep(0.08, 0.14, vColor.g));
  #endif
    // ningún cristal está del todo a plomo: cada ventana refleja un trozo de cielo algo distinto
    vec3 cell = floor(here / vec3(1.7, 3.1, 1.7));
    vec3 tilt = fract(sin(vec3(dot(cell, vec3(12.9, 78.2, 37.7)), dot(cell, vec3(39.3, 11.1, 83.1)), dot(cell, vec3(73.1, 52.2, 9.1)))) * 43758.5) - 0.5;
    vec3 eye = normalize(ray), r = reflect(eye, normalize(facing + tilt * 0.13));
    // a ras de calle lo que se refleja es la casa de enfrente
    float above = smoothstep(0.0, 0.25, r.y - (1.0 - open) * 0.9);
    vec3 seen = mix(vec3(0.2, 0.155, 0.105), pow(cielo(normalize(vec3(r.x, max(r.y, 0.02), r.z))), vec3(2.2)) * 1.25, above);
    float f = 0.24 + 0.7 * pow(1.0 - max(dot(-eye, facing), 0.0), 3.0);
    reflectedLight.directDiffuse += seen * f * pane;
  }
#endif`);
swap('#include <fog_fragment>', /* glsl */`
#ifdef USE_FOG
  {
    // a lo lejos todo se funde con el cielo que tiene detrás: más claro hacia el sol
    vec3 d = normalize(ray);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, min(cielo(vec3(d.x, max(d.y, 0.0), d.z)), vec3(1.0)), smoothstep(fogNear, fogFar, vFogDepth));
  }
#endif`);

/** Pone la luz del cielo calculada para la ciudad. */
export function setSkyMap({ data, n, half }: SkyMap) {
  const t = new THREE.DataTexture(data, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  uniforms.skyMap.value.dispose();
  uniforms.skyMap.value = t;
  uniforms.skyHalf.value = half;
}
