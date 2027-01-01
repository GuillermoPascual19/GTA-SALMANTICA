import * as THREE from 'three';
import { SKY_GLSL, SUN_DIR } from './light';

const SKY_RADIUS = 4000;
/** Capa de las mallas que solo dan sombra: la ve el sol y no la cámara. */
export const SHADOW_LAYER = 1;

/** Dibujante de la ciudad. Lanza un error legible si el navegador no tiene WebGL. */
export function createRenderer(canvas: HTMLCanvasElement, antialias: boolean) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' });
  } catch (cause) {
    throw new Error('Este navegador no puede dibujar en 3D (WebGL). Activa la aceleración por hardware o prueba con otro.', { cause });
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  return renderer;
}

/** Cúpula de cielo con degradado y halo del sol. */
function makeSky() {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir;
      ${SKY_GLSL}
      void main(){ gl_FragColor = vec4(cielo(normalize(vDir)), 1.0); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -1;
  return m;
}

/** Cielo, luz ambiente y sol con sombras. Siguen a la cámara y al punto que se mira. */
export class Daylight {
  private readonly sky = makeSky();
  private readonly sun = new THREE.DirectionalLight('#fff0d2', 2.6);

  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private texel = 0;

  /** `shadowMap`: lado de la imagen de las sombras, en píxeles. */
  constructor(scene: THREE.Scene, shadowMap = 2048) {
    const { sun } = this;
    sun.castShadow = true;
    // 2048 da ~12 cm por texel en la caja de ±120 m a pie; 4096 cuadruplica el coste de la sombra
    sun.shadow.mapSize.setScalar(shadowMap);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.5;
    sun.shadow.camera.layers.enable(SHADOW_LAYER);
    scene.add(this.sky, new THREE.HemisphereLight('#e4eef5', '#9c8466', 1.5), sun, sun.target);
  }

  /** Semilado de la caja de sombras (m) y distancia de dibujo de la cámara, para que el cielo quepa en ella. */
  configure(shadowSize: number, cameraFar: number) {
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -shadowSize;
    sc.right = sc.top = shadowSize;
    sc.near = 10;
    sc.far = 1600;
    sc.updateProjectionMatrix();
    this.texel = (2 * shadowSize) / this.sun.shadow.mapSize.x;
    // ejes de la caja de sombras, como los calcula three.js al mirar hacia el sol
    this.right.crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
    this.up.crossVectors(SUN_DIR, this.right);
    this.fit(cameraFar);
  }

  /** Ajusta el cielo a la distancia de dibujo de la cámara. */
  fit(cameraFar: number) { this.sky.scale.setScalar((cameraFar * 0.95) / SKY_RADIUS); }

  update(focus: THREE.Vector3, camera: THREE.Camera) {
    // la caja avanza de píxel en píxel: si no, los bordes de las sombras tiemblan al andar
    const at = this.sun.target.position.copy(focus), snap = (axis: THREE.Vector3) => { const d = at.dot(axis); at.addScaledVector(axis, Math.round(d / this.texel) * this.texel - d); };
    snap(this.right);
    snap(this.up);
    this.sun.position.copy(at).addScaledVector(SUN_DIR, 800);
    this.sky.position.copy(camera.position);
  }
}

/** Todo lo que puede necesitar un dibujo de `scene`, salvo las baldosas de la ciudad: programas, texturas y lo que se mueve. */
export async function warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const maps = new Set<THREE.Texture>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.MeshLambertMaterial[]) for (const t of [m.map, m.normalMap]) if (t) maps.add(t);
  });
  for (const t of maps) renderer.initTexture(t);
  // espera a los programas que falten sin bloquear la página
  await renderer.compileAsync(scene, camera);
}

/**
 * Sube a la GPU las baldosas de la ciudad poco a poco, ya jugando y empezando por las más cercanas. Son cientos de megas:
 * subirlas todas antes de empezar alargaba la carga, y subir cada una al entrar en la vista daba tirones al conducir o volar.
 */
export class Uploader {
  private readonly queue: { mesh: THREE.Mesh; at: THREE.Vector3; bytes: number; batch: Batch }[] = [];
  private readonly forced: { mesh: THREE.Mesh; batch: Batch }[] = [];
  private readonly seen = new Set<unknown>();

  /** `budget`: bytes por fotograma. `reach`: lo que esté más lejos (m) se sube solo si llega a verse. */
  constructor(groups: readonly THREE.Group[], eye: THREE.Vector3, private readonly budget = 4e6, private readonly reach = Infinity) {
    for (const g of groups) this.add(g.children, eye);
  }

  /**
   * Pone en la cola mallas recién llegadas. Aparecen todas a la vez, cuando está subida la última: si no, se verían
   * balcones en el aire. Avisa entonces con `shown`.
   */
  add(list: readonly THREE.Object3D[], eye: THREE.Vector3, shown: () => void = () => {}) {
    const { seen } = this, batch: Batch = { left: 1, meshes: [], shown };
    for (const mesh of list) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const geo = mesh.geometry as THREE.BufferGeometry, own = mesh instanceof THREE.InstancedMesh ? mesh.instanceMatrix : geo.getAttribute('position');
      if (seen.has(own)) continue; // la malla de la sombra y los árboles de lejos comparten sus datos con otra
      seen.add(own);
      let bytes = mesh instanceof THREE.InstancedMesh ? mesh.instanceMatrix.array.byteLength : geo.index?.array.byteLength ?? 0;
      if (!(mesh instanceof THREE.InstancedMesh)) for (const a of Object.values(geo.attributes)) bytes += (a as THREE.BufferAttribute).array.byteLength;
      const ball = mesh instanceof THREE.InstancedMesh ? mesh.boundingSphere : geo.boundingSphere;
      this.queue.push({ mesh, at: ball?.center.clone() ?? new THREE.Vector3(), bytes, batch });
      batch.left++;
      batch.meshes.push(mesh);
    }
    const far = new Map(this.queue.map((q) => [q, q.at.distanceTo(eye)]));
    this.queue.sort((a, b) => far.get(b)! - far.get(a)!);
    let skip = 0;
    while (skip < this.queue.length && far.get(this.queue[skip])! > this.reach) ready(this.queue[skip++].batch);
    this.queue.splice(0, skip);
    ready(batch);
  }

  get done() { return this.queue.length === 0; }

  /** Justo antes de dibujar (`dt`: lo que ha durado el fotograma anterior; en los equipos lentos se sube más en cada uno). three.js sube los datos de lo que esté visible, aunque quede fuera de la vista. */
  before(dt = 0) {
    for (let left = this.budget * Math.max(1, Math.min(3, dt * 60)); left > 0 && this.queue.length;) {
      const { mesh, bytes, batch } = this.queue.pop()!;
      left -= bytes;
      if (!mesh.frustumCulled) { ready(batch); continue; }
      // de las que aún no se pueden ver se suben los datos sin dibujar nada
      if (mesh.userData.wait) mesh.geometry.setDrawRange(0, 0);
      mesh.visible = true; // quien decide qué se ve lo vuelve a poner en el fotograma siguiente
      mesh.frustumCulled = false;
      this.forced.push({ mesh, batch });
    }
  }

  /** Justo después de dibujar. */
  after() {
    for (const { mesh, batch } of this.forced) { mesh.frustumCulled = true; mesh.geometry.setDrawRange(0, Infinity); ready(batch); }
    this.forced.length = 0;
  }
}

/** Mallas que aparecen a la vez, y cuántas faltan por subir. */
interface Batch { left: number; meshes: THREE.Mesh[]; shown: () => void }

/** Otra malla subida: con la última, ya las puede dibujar quien decide qué se ve (ver `CityLod.add`). */
function ready(batch: Batch) {
  if (--batch.left) return;
  for (const mesh of batch.meshes) {
    mesh.userData.wait = false;
    const shade = mesh.userData.shade as THREE.Mesh | undefined;
    if (shade) shade.visible = true;
  }
  batch.shown();
}
