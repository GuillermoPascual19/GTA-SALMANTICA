import * as THREE from 'three';
import { letteringMaterial } from './build/shops';
import { treeMaterial } from './city';
import { carMaterial } from './models';
import { peopleMaterials } from './people';

/**
 * Pide a la GPU los programas del juego nada más empezar, para que el controlador los compile mientras se construye la
 * ciudad. En Windows cada uno puede tardar décimas de segundo, y antes se pedían todos al final, con la ciudad ya lista.
 *
 * three.js reutiliza un programa cuando coincide la combinación de material, atributos, luces y niebla. Aquí hay una malla
 * mínima por combinación. Si falta alguna no se rompe nada: ese programa se compila al final, como antes. Con `?debug` la
 * consola dice cuántos se han compilado tarde.
 */

/** Atributos de color: cuatro valores (los de Builder), tres, o ninguno. */
type Color = 4 | 3 | 0;
/** Instancias: con color propio, sin él, o ninguna. */
type Many = 'color' | 'si' | 'no';

function mesh(mat: THREE.Material, color: Color, many: Many = 'no', normals = true) {
  const g = new THREE.BufferGeometry(), put = (name: string, size: number) => g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size * 3), size));
  put('position', 3);
  put('uv', 2);
  if (normals) put('normal', 3);
  if (color) put('color', color);
  if (many === 'no') return new THREE.Mesh(g, mat);
  const m = new THREE.InstancedMesh(g, mat, 1);
  if (many === 'color') m.setColorAt(0, new THREE.Color());
  return m;
}

/** Las mallas se guardan para que three.js no suelte sus programas. */
const kept: THREE.Object3D[] = [];

/** `scene` ya con las luces y la niebla del juego. Devuelve cuántos programas ha pedido. */
export function precompile(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const map = new THREE.Texture(), normalMap = new THREE.Texture(), both = THREE.DoubleSide;
  const lambert = (o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial(o);
  const basic = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial(o);
  const skinned = (mat: THREE.Material) => {
    const { geometry } = mesh(mat, 3), m = new THREE.SkinnedMesh(geometry, mat);
    for (const name of ['skinIndex', 'skinWeight']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(12), 4));
    m.bind(new THREE.Skeleton([new THREE.Bone()]));
    return m;
  };
  const painted = { vertexColors: true }, glazed = lambert({ ...painted, map, alphaTest: 0.35 }), panes = lambert({ ...painted, side: both });
  glazed.defines = panes.defines = { VIDRIO: '' };
  const people = peopleMaterials();
  const seen = new THREE.Group(), shade = new THREE.Group();
  seen.add(
    // ciudad: suelos, muros, huecos, rejas, rótulos, árboles, farolas, señales y balcones
    mesh(lambert({ map }), 0), mesh(lambert(painted), 4), mesh(lambert({ ...painted, side: both }), 4),
    mesh(lambert({ ...painted, map }), 4), mesh(lambert({ ...painted, map, normalMap }), 4), mesh(glazed, 4), mesh(panes, 4),
    mesh(letteringMaterial(map), 4), mesh(treeMaterial(), 3, 'color'), mesh(lambert(painted), 3, 'si'), mesh(lambert({ map }), 0, 'si'), mesh(lambert(), 0, 'color'),
    // semáforos y palomas
    mesh(lambert({ ...painted, side: both }), 3, 'si'), mesh(basic({ toneMapped: false }), 0, 'color'), mesh(lambert({ ...painted, side: both }), 3, 'color'),
    // gente, coches, ranas y jugador
    mesh(people.mat, 0, 'si'), mesh(carMaterial(), 3, 'color'), mesh(carMaterial(), 3),
    mesh(new THREE.MeshStandardMaterial(), 0, 'si'), skinned(new THREE.MeshStandardMaterial(painted)),
    // humo, chispas, marcas de las ruedas y guías de las misiones
    mesh(lambert({ transparent: true }), 0, 'si'), mesh(basic({ toneMapped: false }), 0, 'si'),
    mesh(basic({ ...painted, transparent: true, side: both }), 4, 'no', false), mesh(basic({ transparent: true, side: both }), 0),
    mesh(basic({ transparent: true, fog: false }), 0),
  );
  // la pasada de sombras dibuja la cara de atrás, y las dos de lo que tiene dos
  const depth = (o: THREE.MeshDepthMaterialParameters = {}) => new THREE.MeshDepthMaterial({ side: THREE.BackSide, ...o });
  people.depth.side = THREE.BackSide;
  shade.add(
    mesh(depth({ map }), 0), mesh(depth(), 0, 'color'), mesh(depth(), 0, 'si'), mesh(depth({ side: both }), 0), mesh(people.depth, 0, 'si'),
    mesh(depth({ side: both }), 0, 'si'), mesh(depth({ side: both }), 0, 'color'), skinned(depth()),
  );
  renderer.compile(scene, camera); // el cielo
  renderer.compile(seen, camera, scene);
  // las sombras se dibujan en una textura y sin niebla, y eso también cambia el programa
  const target = new THREE.WebGLRenderTarget(1, 1), { fog } = scene;
  scene.fog = null;
  renderer.setRenderTarget(target);
  renderer.compile(shade, camera, scene);
  renderer.setRenderTarget(null);
  scene.fog = fog;
  target.dispose();
  kept.push(seen, shade);
  return renderer.info.programs?.length ?? 0;
}
