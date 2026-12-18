import * as THREE from 'three';
import { groundY } from './terrain';

export type DropKind = 'walk' | 'drive';

export interface StreetViewOptions {
  canvas: HTMLCanvasElement;
  camera: THREE.Camera;
  /** Botones que se arrastran al mapa (data-drop="walk" | "drive"). */
  handles: HTMLElement[];
  /** Menú que aparece al pinchar en el mapa, con botones data-pick="walk" | "drive" | "close". */
  menu: HTMLElement;
  /** Si el punto es válido para cada tipo (fuera de edificios, cerca de una calzada...). */
  isValid: (kind: DropKind, x: number, z: number) => boolean;
  /** El jugador baja al mapa en (x, z). */
  onDrop: (kind: DropKind, x: number, z: number) => void;
  /** Solo funciona mientras esto sea cierto (vista aérea). */
  active: () => boolean;
  /** Punto del suelo en el centro de la vista, para usar los botones con el teclado. */
  center: () => THREE.Vector3;
}

const CLICK_PX = 6; // más movimiento que esto es arrastrar el mapa, no pinchar
const CLICK_MS = 450;

/**
 * Bajar a la calle desde la vista aérea, como el muñequito de los mapas:
 *  - arrastrar el muñequito (o el coche) hasta un punto del mapa y soltar, o
 *  - pinchar en el mapa y elegir «a pie» o «en coche».
 * Un marcador en el suelo indica dónde se va a aparecer (verde si se puede, rojo si no).
 */
export class StreetView {
  readonly marker: THREE.Group;
  private readonly ring: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly ray = new THREE.Raycaster();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly ndc = new THREE.Vector2();
  private readonly hit = new THREE.Vector3();
  private dragging: { kind: DropKind; el: HTMLElement; id: number; x0: number; y0: number } | null = null;
  private press: { x: number; y: number; t: number; id: number } | null = null;
  private picked = new THREE.Vector3();

  constructor(private o: StreetViewOptions) {
    this.ringMat = new THREE.MeshBasicMaterial({ color: '#3fd47a', transparent: true, opacity: 0.85, depthTest: false, fog: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.2, 32).rotateX(-Math.PI / 2), this.ringMat);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 14, 8).translate(0, 7, 0), this.ringMat);
    this.marker = new THREE.Group();
    this.marker.add(this.ring, pole);
    this.marker.renderOrder = 10;
    this.marker.visible = false;

    for (const el of o.handles) {
      const kind = el.dataset.drop === 'drive' ? 'drive' : 'walk';
      el.addEventListener('pointerdown', (e) => this.startDrag(e, el, kind));
      el.addEventListener('pointermove', (e) => this.moveDrag(e));
      el.addEventListener('pointerup', (e) => this.endDrag(e, true));
      el.addEventListener('pointercancel', (e) => this.endDrag(e, false));
      // teclado / lectores de pantalla: baja en el centro de la vista
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        const c = o.center();
        this.tryDrop(kind, c.x, c.z);
      });
    }

    o.canvas.addEventListener('pointerdown', (e) => {
      if (!o.active() || e.button !== 0 || !e.isPrimary) return;
      this.closeMenu();
      this.press = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    });
    o.canvas.addEventListener('pointerup', (e) => {
      const p = this.press;
      this.press = null;
      if (!p || p.id !== e.pointerId || !o.active()) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_PX || performance.now() - p.t > CLICK_MS) return;
      if (this.groundAt(e.clientX, e.clientY)) this.openMenu(e.clientX, e.clientY);
    });

    o.menu.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pick]');
      if (!btn) return;
      const pick = btn.dataset.pick;
      this.closeMenu();
      if (pick === 'walk' || pick === 'drive') this.tryDrop(pick, this.picked.x, this.picked.z);
    });
    addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeMenu(); });
  }

  /** Cierra el menú y quita el marcador (al salir de la vista aérea). */
  reset() {
    this.closeMenu();
    this.marker.visible = false;
  }

  private groundAt(cx: number, cy: number) {
    const r = this.o.canvas.getBoundingClientRect();
    this.ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.o.camera);
    // Relieve: se corta el rayo con un plano a la altura del suelo y se corrige unas veces
    this.ground.constant = 0;
    let hit = this.ray.ray.intersectPlane(this.ground, this.hit);
    for (let i = 0; hit && i < 5; i++) {
      this.ground.constant = -groundY(hit.x, hit.z);
      hit = this.ray.ray.intersectPlane(this.ground, this.hit);
    }
    return hit;
  }

  private showMarker(kind: DropKind, x: number, z: number) {
    const ok = this.o.isValid(kind, x, z);
    this.ringMat.color.set(ok ? '#3fd47a' : '#e0533a');
    this.marker.position.set(x, groundY(x, z) + 0.3, z);
    // tamaño constante en pantalla, se vea desde donde se vea
    const d = this.o.camera.position.distanceTo(this.marker.position);
    this.marker.scale.setScalar(Math.min(10, Math.max(1, d / 70)));
    this.marker.visible = true;
    return ok;
  }

  private tryDrop(kind: DropKind, x: number, z: number) {
    if (!this.showMarker(kind, x, z)) return;
    this.marker.visible = false;
    this.o.onDrop(kind, x, z);
  }

  private startDrag(e: PointerEvent, el: HTMLElement, kind: DropKind) {
    if (!this.o.active() || !e.isPrimary) return;
    e.preventDefault();
    this.closeMenu();
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    this.dragging = { kind, el, id: e.pointerId, x0: e.clientX, y0: e.clientY };
  }

  private moveDrag(e: PointerEvent) {
    const d = this.dragging;
    if (!d || d.id !== e.pointerId) return;
    d.el.style.transform = `translate(${e.clientX - d.x0}px, ${e.clientY - d.y0}px)`;
    const g = this.groundAt(e.clientX, e.clientY);
    if (g) this.showMarker(d.kind, g.x, g.z);
    else this.marker.visible = false;
  }

  private endDrag(e: PointerEvent, drop: boolean) {
    const d = this.dragging;
    if (!d || d.id !== e.pointerId) return;
    this.dragging = null;
    d.el.classList.remove('dragging');
    d.el.style.transform = '';
    if (d.el.hasPointerCapture(e.pointerId)) d.el.releasePointerCapture(e.pointerId);
    const moved = Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > CLICK_PX;
    const g = moved && drop ? this.groundAt(e.clientX, e.clientY) : null;
    if (g) this.tryDrop(d.kind, g.x, g.z);
    else if (!moved && drop) { const c = this.o.center(); this.tryDrop(d.kind, c.x, c.z); } // un toque: baja en el centro
    else this.marker.visible = false;
  }

  private openMenu(cx: number, cy: number) {
    this.picked.copy(this.hit);
    this.showMarker('walk', this.picked.x, this.picked.z);
    const m = this.o.menu;
    const walkOk = this.o.isValid('walk', this.picked.x, this.picked.z);
    const driveOk = this.o.isValid('drive', this.picked.x, this.picked.z);
    m.querySelector<HTMLButtonElement>('[data-pick="walk"]')!.disabled = !walkOk;
    m.querySelector<HTMLButtonElement>('[data-pick="drive"]')!.disabled = !driveOk;
    m.hidden = false;
    // dentro de la pantalla
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, cx + 12))}px`;
    m.style.top = `${Math.min(innerHeight - h - 8, Math.max(8, cy - h / 2))}px`;
    m.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }

  private closeMenu() {
    if (this.o.menu.hidden) return;
    this.o.menu.hidden = true;
    this.marker.visible = false;
  }
}
