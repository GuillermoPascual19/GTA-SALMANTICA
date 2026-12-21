import * as THREE from 'three';
import { mergeColored } from './meshes';

/**
 * Modelos compartidos. Cada geometría se crea una sola vez y la reutilizan todos los que la necesitan
 * (el tráfico instanciado y el coche del jugador usan exactamente el mismo buffer en la GPU).
 */
let car: THREE.BufferGeometry | null = null;

/** Turismo genérico de 4,2 m con colores por vértice; la carrocería es blanca para poder teñirla. */
export function carGeometry() {
  if (car) return car;
  const body = new THREE.BoxGeometry(1.8, 0.62, 4.2).translate(0, 0.62, 0);
  const hood = new THREE.BoxGeometry(1.76, 0.2, 1.1).translate(0, 0.98, 1.45);
  const cabin = new THREE.BoxGeometry(1.6, 0.62, 2.0).translate(0, 1.24, -0.25);
  const glass = new THREE.BoxGeometry(1.64, 0.46, 1.9).translate(0, 1.27, -0.25);
  const wheel = (x: number, z: number) => new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10).rotateZ(Math.PI / 2).translate(x, 0.34, z);
  const light = (x: number, z: number, c: string): [THREE.BufferGeometry, string] => [new THREE.BoxGeometry(0.36, 0.14, 0.05).translate(x, 0.78, z), c];
  car = mergeColored([
    [body, '#ffffff'], [hood, '#ffffff'], [cabin, '#ffffff'], [glass, '#2a3440'],
    [wheel(0.85, 1.35), '#151515'], [wheel(-0.85, 1.35), '#151515'], [wheel(0.85, -1.35), '#151515'], [wheel(-0.85, -1.35), '#151515'],
    light(0.6, 2.11, '#fff6d8'), light(-0.6, 2.11, '#fff6d8'), light(0.6, -2.11, '#ff3b2f'), light(-0.6, -2.11, '#ff3b2f'),
  ]);
  return car;
}

export const CAR_COLORS = ['#c9372c', '#f2f0ea', '#1f2a44', '#8d9399', '#2b2b2b', '#d9a227', '#3f6b4f', '#5b7fa6', '#e8e4da', '#7a2430'];
