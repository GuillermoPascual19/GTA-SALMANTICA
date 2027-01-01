import * as THREE from 'three';
import { SUN_DIR } from './light';
import { SHADOW_LAYER } from './scene';
import type { Sight } from './sight';
import { SECTORS } from './tiling';

/**
 * Ahorra vértices de la ciudad sin que se note, de cuatro formas:
 * - Lo que tapan los edificios más cercanos no se dibuja (ver sight.ts).
 * - El relieve menudo de las fachadas (alféizares, impostas, cantos de los balcones) solo se dibuja de cerca: de lejos
 *   mide menos de un píxel y son millones de vértices.
 * - De cada baldosa solo se dibujan los muros que pueden mirar hacia la cámara. Los demás los descartaría la GPU
 *   igualmente, pero después de procesarlos. La imagen no cambia.
 * - La sombra de los edificios se dibuja con una malla aparte (los mismos datos en la GPU), así puede faltar en la pantalla
 *   lo que solo hace falta para la sombra. Y como three.js la calcula con las caras que no ven el sol, las demás sobran.
 */

/** Hasta dónde se dibuja el relieve menudo, en m. A esa distancia un alféizar de 9 cm ocupa medio píxel a 1080 líneas. */
const DETAIL_M = 160;
/** Hasta dónde se dibuja lo pequeño (m), por el nombre de la malla: más lejos ocupa un píxel o poco más, y desde el aire son muchísimas piezas. */
const SMALL: Record<string, number> = { openings: 1100, details: 600, 'shop-signs': 450, signs: 450, lamps: 600 };
/** Lado de sus baldosas (m): cuanto más pequeñas, más ajustado queda el corte. */
const DETAIL_TILE_M = 107;
/** Lo que puede moverse la cámara sin repetir la cuenta (m); es también el margen de la prueba. */
const SLACK = 1;

/** Marca una malla como relieve menudo. `tileGroup` conserva las marcas al repartirla. */
export function markDetail(mesh: THREE.Mesh) {
  mesh.userData.tile = DETAIL_TILE_M;
  mesh.userData.detail = true;
}
/** Pide a `tileGroup` que ordene sus triángulos por rumbo. Solo para materiales de una cara. */
export function markFacing(mesh: THREE.Mesh) { mesh.userData.facing = true; }

const EDGES = Array.from({ length: SECTORS + 1 }, (_, i) => { const a = (i / SECTORS) * 2 * Math.PI; return [Math.cos(a), Math.sin(a)] as const; });

/** ¿Puede verse desde (x, z) algún muro del rumbo `s` que esté dentro de la caja? */
export function faces(box: THREE.Box3, s: number, x: number, z: number) {
  // basta con los dos extremos del rumbo: si ninguno mira a la cámara, los de en medio tampoco
  for (const [nx, nz] of [EDGES[s], EDGES[s + 1]]) {
    const far = (x - (nx > 0 ? box.min.x : box.max.x)) * nx + (z - (nz > 0 ? box.min.z : box.max.z)) * nz;
    if (far > -SLACK - 0.1) return true;
  }
  return false;
}

/** La malla que da la sombra de `mesh`: solo los rumbos de espaldas al sol y lo que no es vertical. */
function shadowOf(mesh: THREE.Mesh, starts: ArrayLike<number>) {
  const src = mesh.geometry as THREE.BufferGeometry, g = new THREE.BufferGeometry();
  g.setIndex(src.index);
  for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.getAttribute(name));
  g.boundingBox = src.boundingBox;
  g.boundingSphere = src.boundingSphere;
  runs(g, starts, (s) => [EDGES[s], EDGES[s + 1]].some(([x, z]) => x * SUN_DIR.x + z * SUN_DIR.z < 1e-3));
  const m = new THREE.Mesh(g, mesh.material);
  m.name = `${mesh.name}-sombra`;
  m.castShadow = true;
  m.layers.set(SHADOW_LAYER);
  return m;
}

/** Deja en los grupos de la geometría los rumbos que cumplan `on` (y lo que no es vertical); los seguidos, en una sola llamada de dibujo. */
function runs(g: THREE.BufferGeometry, starts: ArrayLike<number>, on: (s: number) => boolean) {
  g.clearGroups();
  let from = 0;
  for (let s = 0; s < SECTORS; s++) {
    if (on(s)) continue;
    if (starts[s] > from) g.addGroup(from, starts[s] - from, 0);
    from = starts[s + 1];
  }
  if (starts[SECTORS + 1] > from) g.addGroup(from, starts[SECTORS + 1] - from, 0);
}

/** Caja que ocupa algo con su sombra en el suelo (con margen para las cuestas abajo). */
export function withShadow(box: THREE.Box3) {
  const k = ((box.max.y - box.min.y) * 1.5) / SUN_DIR.y;
  return box.clone().union(box.clone().translate(new THREE.Vector3(-SUN_DIR.x * k, 0, -SUN_DIR.z * k)));
}

interface Tile {
  mesh: THREE.Mesh;
  box: THREE.Box3;
  /** Primer vértice de cada rumbo, y el final. */
  starts?: ArrayLike<number>;
  /** La malla que da su sombra. */
  shade?: THREE.Mesh;
  /** Última vez que se vio (s). */
  seen: number;
}

/** Decide en cada momento qué se dibuja de cada baldosa. Se crea después de `tileGroup`. */
export class CityLod {
  private readonly tiles: Tile[] = [];
  private readonly last = new THREE.Vector3(Infinity, 0, 0);

  /** Hasta dónde se dibuja el relieve menudo (m). */
  detail = DETAIL_M;
  /** Lo que esté más lejos (m) y lleve un rato sin verse suelta la memoria de la gráfica. */
  keep = Infinity;
  /** Parte de la distancia normal a la que se dibuja el relieve: baja cuando el equipo no llega. */
  near = 1;
  private clock = 0;
  private sweep = 0;

  constructor(...groups: THREE.Group[]) { for (const g of groups) this.add(g, g.children.slice()); }

  /**
   * Empieza a llevar las mallas `list`, hijas de `group`. `late`: han llegado con la partida en marcha y no se dibujan hasta
   * que `Uploader` las suba, para no dar un tirón.
   */
  add(group: THREE.Group, list: readonly THREE.Object3D[], late = false) {
    for (const o of list) {
      if (!(o instanceof THREE.Mesh) || o.userData.own) continue;
      const g = o.geometry as THREE.BufferGeometry, starts = g.userData.sectors as ArrayLike<number> | undefined, of = o instanceof THREE.InstancedMesh ? o : g;
      if (!of.boundingBox) of.computeBoundingBox();
      let box = of.boundingBox!, shade: THREE.Mesh | undefined;
      if (starts) {
        // con una lista de materiales, three.js dibuja solo los grupos de la geometría
        o.material = [o.material as THREE.Material];
        runs(g, starts, () => true);
        if (o.castShadow) {
          o.castShadow = false;
          group.add(shade = shadowOf(o, starts));
        }
      } else if (o.castShadow) box = withShadow(box);
      if (late) {
        o.userData.wait = true;
        if (shade) { shade.visible = false; o.userData.shade = shade; }
      }
      this.tiles.push({ mesh: o, box, starts, shade, seen: this.clock });
    }
    this.last.x = Infinity; // hay baldosas nuevas sin repasar
  }

  /** Olvida las mallas que ya no están en la escena. */
  prune() { this.tiles.splice(0, Infinity, ...this.tiles.filter((t) => t.mesh.parent)); }

  /** `sight`: lo que tapan los edificios desde la cámara en este fotograma. */
  update(eye: THREE.Vector3, sight?: Sight, dt = 0) {
    this.clock += dt;
    const moved = this.last.distanceTo(eye) >= SLACK;
    if (moved) this.last.copy(eye);
    for (const t of this.tiles) {
      const { mesh, box, starts } = t, reach = mesh.userData.detail ? this.detail : SMALL[mesh.name] ?? 0;
      mesh.visible = !mesh.userData.wait && !(reach && box.distanceToPoint(eye) >= reach * this.near) && (!sight || sight.box(box));
      if (mesh.visible) t.seen = this.clock;
      if (moved && starts) runs(mesh.geometry as THREE.BufferGeometry, starts, (s) => faces(box, s, eye.x, eye.z));
    }
    if (this.keep < Infinity && (this.sweep += dt) > 2) { this.sweep = 0; this.free(eye); }
  }

  /** Suelta de la gráfica lo lejano que no se ha visto en 15 s. three.js lo vuelve a subir si hace falta. */
  private free(eye: THREE.Vector3) {
    for (const t of this.tiles) {
      if (this.clock - t.seen < 15 || t.mesh instanceof THREE.InstancedMesh || t.box.distanceToPoint(eye) < this.keep) continue;
      t.seen = Infinity; // ya suelta: no se repite hasta que vuelva a verse
      (t.mesh.geometry as THREE.BufferGeometry).dispose();
      (t.shade?.geometry as THREE.BufferGeometry | undefined)?.dispose(); // comparte sus datos
    }
  }
}
