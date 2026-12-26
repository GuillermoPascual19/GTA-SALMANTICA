import * as THREE from 'three';
import { tileGroup } from './chunks';
import { withShadow } from './cityLod';
import { mergeColored } from './meshes';
import type { Sight } from './sight';

const NEAR = 95; // m: a partir de aquí, la copa sencilla

/** Árbol de lejos: la misma silueta con una octava parte de los vértices. */
function farTree() {
  const crown = new THREE.OctahedronGeometry(1, 1), p = crown.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = 1 + 0.1 * Math.sin(x * 5 + y * 3) * Math.cos(z * 4 - y);
    p.setXYZ(i, x * 2.35 * r, 4.9 + y * 2.45 * r, z * 2.35 * r);
  }
  const geo = mergeColored([[new THREE.CylinderGeometry(0.2, 0.28, 3, 3, 1, true).translate(0, 1.5, 0), '#6b4e35'], [crown, '#ffffff']]);
  // luz de arriba, como en la copa de cerca, y normales redondas
  const at = geo.getAttribute('position'), nor = geo.getAttribute('normal'), col = geo.getAttribute('color'), from = at.count - p.count;
  for (let i = from; i < at.count; i++) {
    const n = new THREE.Vector3(at.getX(i), at.getY(i) - 4.9, at.getZ(i)).normalize(), k = (0.6 + 0.2 * (n.y + 1)) * 0.93;
    nor.setXYZ(i, n.x, n.y, n.z);
    col.setXYZ(i, k, k, k);
  }
  geo.computeBoundingSphere();
  return geo;
}

/** Cambia los árboles lejanos por una versión sencilla, baldosa a baldosa. Son miles y se llevaban un cuarto de los vértices. */
export class TreeLod {
  private readonly tiles: { near: THREE.InstancedMesh; far: THREE.InstancedMesh; box: THREE.Box3; shade: THREE.Box3 }[] = [];

  /** `size`: lado de las baldosas de árboles; se llama antes de repartir el resto de la ciudad. */
  constructor(group: THREE.Group, size: number) {
    const trees = group.children.filter((o) => o instanceof THREE.InstancedMesh && o.name === 'trees');
    if (!trees.length) return;
    const own = new THREE.Group(), geo = farTree();
    own.add(...trees);
    tileGroup(own, size);
    for (const near of own.children.slice() as THREE.InstancedMesh[]) {
      const far = new THREE.InstancedMesh(geo, near.material, near.count);
      far.instanceMatrix = near.instanceMatrix; // los mismos datos en la GPU
      far.instanceColor = near.instanceColor;
      far.castShadow = near.castShadow;
      far.receiveShadow = near.receiveShadow;
      far.name = 'trees-lejos';
      near.computeBoundingBox();
      far.computeBoundingSphere();
      near.userData.own = far.userData.own = true; // CityLod no los toca
      const box = near.boundingBox!.clone();
      this.tiles.push({ near, far, box, shade: withShadow(box) });
      group.add(near, far);
    }
  }

  update(eye: THREE.Vector3, sight?: Sight) {
    for (const t of this.tiles) {
      const close = t.box.distanceToPoint(eye) < NEAR, seen = !sight || sight.box(t.shade);
      t.near.visible = seen && close;
      t.far.visible = seen && !close;
    }
  }
}
