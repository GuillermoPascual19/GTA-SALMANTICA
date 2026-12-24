import * as THREE from 'three';

/**
 * Ahorra vértices de los edificios sin que se note, de dos formas:
 * - El relieve menudo de las fachadas (alféizares, impostas, cantos de los balcones) solo se dibuja de cerca: de lejos
 *   mide menos de un píxel y son millones de vértices.
 * - De cada baldosa solo se dibujan los muros que pueden mirar hacia la cámara. Los demás los descartaría la GPU
 *   igualmente, pero después de procesarlos. La imagen no cambia.
 */

/** Hasta dónde se dibuja el relieve menudo, en m. A esa distancia un alféizar de 9 cm ocupa medio píxel a 1080 líneas. */
const DETAIL_M = 160;
/** Lado de sus baldosas (m): cuanto más pequeñas, más ajustado queda el corte. */
const DETAIL_TILE_M = 107;
/** Rumbos en que se reparten los muros de una baldosa; el grupo SECTORS es lo que no es vertical y se dibuja siempre. */
export const SECTORS = 16;
/** Lo que puede moverse la cámara sin repetir la cuenta (m); es también el margen de la prueba. */
const SLACK = 1;

/** Marca una malla como relieve menudo. `tileGroup` conserva las marcas al repartirla. */
export function markDetail(mesh: THREE.Mesh) {
  mesh.userData.tile = DETAIL_TILE_M;
  mesh.userData.detail = true;
}
/** Pide a `tileGroup` que ordene sus triángulos por rumbo. Solo para materiales de una cara. */
export function markFacing(mesh: THREE.Mesh) { mesh.userData.facing = true; }

/** Rumbo (0 a SECTORS-1) hacia el que mira el triángulo que empieza en el vértice i, o SECTORS si no es vertical. */
export function sectorOf(p: ArrayLike<number>, i: number) {
  const k = i * 3, ux = p[k + 3] - p[k], uy = p[k + 4] - p[k + 1], uz = p[k + 5] - p[k + 2];
  const vx = p[k + 6] - p[k], vy = p[k + 7] - p[k + 1], vz = p[k + 8] - p[k + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, flat = Math.hypot(nx, nz);
  if (!(flat > 0) || Math.abs(ny) > flat * 1e-3) return SECTORS;
  return Math.floor((Math.atan2(nz, nx) / (2 * Math.PI) + 1) * SECTORS) % SECTORS;
}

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

interface Tile { mesh: THREE.Mesh; box: THREE.Box3; /** Primer vértice de cada rumbo, y el final. */ starts?: ArrayLike<number> }

/** Decide en cada momento qué se dibuja de cada baldosa. Se crea después de `tileGroup`. */
export class CityLod {
  private readonly tiles: Tile[] = [];
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private lastReach = -1;

  constructor(group: THREE.Group) {
    for (const o of group.children) {
      if (!(o instanceof THREE.Mesh)) continue;
      const g = o.geometry as THREE.BufferGeometry, starts = g.userData.sectors as ArrayLike<number> | undefined;
      if (!starts && !o.userData.detail) continue;
      if (!g.boundingBox) g.computeBoundingBox();
      if (starts) {
        // con una lista de materiales, three.js dibuja solo los grupos de la geometría
        o.material = [o.material as THREE.Material];
        g.clearGroups();
        g.addGroup(0, starts[SECTORS + 1], 0);
      }
      this.tiles.push({ mesh: o, box: g.boundingBox!, starts });
    }
  }

  /** `reach`: distancia (m) a la que un edificio ya no puede dar sombra en la caja del sol; más cerca se dibuja entero. */
  update(eye: THREE.Vector3, reach: number) {
    if (reach === this.lastReach && this.last.distanceTo(eye) < SLACK) return;
    this.last.copy(eye);
    this.lastReach = reach;
    for (const { mesh, box, starts } of this.tiles) {
      const d = box.distanceToPoint(eye);
      if (mesh.userData.detail) {
        mesh.visible = d < DETAIL_M;
        if (!mesh.visible) continue;
      }
      if (!starts) continue;
      const g = mesh.geometry as THREE.BufferGeometry, all = mesh.castShadow && d < reach;
      g.clearGroups();
      // los rumbos que se ven suelen ser seguidos: una o dos llamadas de dibujo por baldosa
      for (let s = 0, from = 0; s <= SECTORS; s++) {
        const on = all || s === SECTORS || faces(box, s, eye.x, eye.z);
        if (!on) {
          if (starts[s] > from) g.addGroup(from, starts[s] - from, 0);
          from = starts[s + 1];
        } else if (s === SECTORS && starts[s + 1] > from) g.addGroup(from, starts[s + 1] - from, 0);
      }
    }
  }
}
