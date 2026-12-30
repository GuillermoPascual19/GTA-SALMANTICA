import * as THREE from 'three';

/** Sol de tarde desde el suroeste. */
export const SUN_DIR = new THREE.Vector3(-0.55, 0.55, 0.62).normalize();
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
    uniforms: { sunDir: { value: SUN_DIR } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 sunDir; varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, -0.1, 1.0);
        vec3 horizon = vec3(0.96, 0.82, 0.62);
        vec3 zenith = vec3(0.32, 0.55, 0.82);
        vec3 col = mix(horizon, zenith, pow(max(h, 0.0), 0.55));
        float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        col += vec3(1.0, 0.8, 0.5) * pow(s, 64.0) * 0.9 + vec3(1.0, 0.7, 0.4) * pow(s, 6.0) * 0.18;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -1;
  return m;
}

/** Cielo, luz ambiente y sol con sombras. Siguen a la cámara y al punto que se mira. */
export class Daylight {
  private readonly sky = makeSky();
  private readonly sun = new THREE.DirectionalLight('#fff0d2', 2.6);

  constructor(scene: THREE.Scene) {
    const { sun } = this;
    sun.castShadow = true;
    // 2048 da ~12 cm por texel en la caja de ±120 m a pie; 4096 cuadruplicaba el coste de la sombra
    sun.shadow.mapSize.setScalar(2048);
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
    this.sky.scale.setScalar((cameraFar * 0.95) / SKY_RADIUS);
  }

  update(focus: THREE.Vector3, camera: THREE.Camera) {
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(SUN_DIR, 800);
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
  private readonly queue: { mesh: THREE.Mesh; at: THREE.Vector3; bytes: number }[] = [];
  private readonly forced: THREE.Mesh[] = [];

  /** `budget`: bytes por fotograma. */
  constructor(groups: readonly THREE.Group[], eye: THREE.Vector3, private readonly budget = 4e6) {
    const seen = new Set<unknown>();
    for (const g of groups) for (const mesh of g.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const geo = mesh.geometry as THREE.BufferGeometry, own = mesh instanceof THREE.InstancedMesh ? mesh.instanceMatrix : geo.getAttribute('position');
      if (seen.has(own)) continue; // la malla de la sombra y los árboles de lejos comparten sus datos con otra
      seen.add(own);
      let bytes = mesh instanceof THREE.InstancedMesh ? mesh.instanceMatrix.array.byteLength : geo.index?.array.byteLength ?? 0;
      if (!(mesh instanceof THREE.InstancedMesh)) for (const a of Object.values(geo.attributes)) bytes += (a as THREE.BufferAttribute).array.byteLength;
      const ball = mesh instanceof THREE.InstancedMesh ? mesh.boundingSphere : geo.boundingSphere;
      this.queue.push({ mesh, at: ball?.center.clone() ?? new THREE.Vector3(), bytes });
    }
    const far = new Map(this.queue.map((q) => [q, q.at.distanceToSquared(eye)]));
    this.queue.sort((a, b) => far.get(b)! - far.get(a)!);
  }

  get done() { return this.queue.length === 0; }

  /** Justo antes de dibujar: three.js sube los datos de lo que esté visible, aunque quede fuera de la vista. */
  before() {
    for (let left = this.budget; left > 0 && this.queue.length;) {
      const { mesh, bytes } = this.queue.pop()!;
      left -= bytes;
      if (!mesh.frustumCulled) continue;
      mesh.visible = true; // quien decide qué se ve lo vuelve a poner en el fotograma siguiente
      mesh.frustumCulled = false;
      this.forced.push(mesh);
    }
  }

  /** Justo después de dibujar. */
  after() {
    for (const m of this.forced) m.frustumCulled = true;
    this.forced.length = 0;
  }
}
