/**
 * Interfaz de las misiones: menú (tecla M), panel del objetivo con flecha, distancia y tiempo, avisos al llegar,
 * y el marcador 3D (columna de luz y anillo en el suelo) del sitio al que hay que ir.
 *
 * Todo el texto entra con textContent: nada de los datos se interpreta como HTML.
 */
import * as THREE from 'three';
import type { City } from './types';
import { $ } from './dom';
import { isShortcut } from './input';
import { surfaceY } from './terrain';
import {
  addResult, buildMissions, fmtTime, loadRecords, makeTaxi, MissionRun, saveRecords,
  type Mission, type MissionEvent, type PlayMode, type Records, type Snap,
} from './missions';

export interface MissionHost {
  city: City;
  snap: Snap;
  /** Dónde está el jugador ahora y cómo se mueve. */
  state(): { mode: PlayMode; x: number; z: number; speed: number };
  /** Lleva al jugador a (x, z), a pie o en coche, mirando hacia (faceX, faceZ). */
  startAt(kind: 'walk' | 'drive', x: number, z: number, faceX: number, faceZ: number): boolean;
  toast(msg: string): void;
  /** Se ha completado una misión: lo que paga (texto que se añade al aviso). */
  reward?(medal: 'oro' | 'plata' | 'bronce' | null): string;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const NEED_LABEL = { walk: 'A pie', drive: 'En coche', any: 'A pie o en coche' } as const;
const MEDAL_LABEL = { oro: 'Oro', plata: 'Plata', bronce: 'Bronce' } as const;
const GOLD = new THREE.Color('#ffc94a');

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

function fmtDist(m: number) {
  return m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
}

export class Missions {
  /** Añadir a la escena: marcador del objetivo. */
  readonly marker = new THREE.Group();
  private readonly missions: Mission[];
  private records: Records;
  private run: MissionRun | null = null;
  private storage: Storage | undefined;

  private beam: THREE.Mesh;
  private ring: THREE.Mesh;
  private area: THREE.Mesh;
  private areaFill: THREE.Mesh;
  private pulse = 0;
  private uiTimer = 0;
  private bannerTimer = 0;
  private fwd = new THREE.Vector3();

  private menu = $('mission-menu');
  private list = $('mission-list');
  private panel = $('mission-panel');
  private banner = $('mission-banner');

  constructor(private host: MissionHost) {
    try { this.storage = localStorage; } catch { this.storage = undefined; }
    this.records = loadRecords(this.storage);
    this.missions = buildMissions(host.city, host.snap);

    const mat = (opacity: number, color = GOLD) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const beamGeo = new THREE.CylinderGeometry(1, 1, 70, 20, 1, true);
    beamGeo.translate(0, 35, 0);
    this.beam = new THREE.Mesh(beamGeo, mat(0.35));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), mat(0.75));
    this.area = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96).rotateX(-Math.PI / 2), mat(0.6, new THREE.Color('#ff8a4a')));
    this.areaFill = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), mat(0.07, new THREE.Color('#ff8a4a')));
    for (const m of [this.beam, this.ring, this.area, this.areaFill]) { m.renderOrder = 2; this.marker.add(m); }
    this.marker.visible = false;

    this.renderList();
    $('missions-btn').addEventListener('click', () => this.toggleMenu());
    $('mission-close').addEventListener('click', () => this.toggleMenu(false));
    $('mission-quit').addEventListener('click', () => this.quit());
    addEventListener('keydown', (e) => {
      if (e.repeat || isShortcut(e)) return;
      if (e.code === 'KeyM') this.toggleMenu();
      else if (e.code === 'Escape' && !this.menu.hidden) this.toggleMenu(false);
    });
  }

  get active() { return this.run !== null; }

  toggleMenu(show = this.menu.hidden) {
    this.menu.hidden = !show;
    if (show) {
      this.renderList();
      this.list.querySelector('button')?.focus();
    } else document.getElementById('game')?.focus();
  }

  private renderList() {
    this.list.replaceChildren(...this.missions.map((m) => {
      const li = el('li');
      const b = el('button', 'mission-item');
      b.type = 'button';
      const head = el('span', 'mission-item-head');
      head.append(el('span', 'tag', m.tag), el('strong', undefined, m.title), el('span', 'need', NEED_LABEL[m.need]));
      const rec = this.records[m.id];
      const recText = !rec
        ? 'Sin jugar'
        : m.random
          ? `${rec.done} ${rec.done === 1 ? 'viaje' : 'viajes'} · mejor ${fmtTime(rec.best)}${rec.medal ? ` · ${MEDAL_LABEL[rec.medal]}` : ''}`
          : `Mejor tiempo ${fmtTime(rec.best)}${rec.medal ? ` · ${MEDAL_LABEL[rec.medal]}` : ''}`;
      b.append(head, el('span', 'brief', m.brief), el('span', `record${rec?.medal ? ` medal-${rec.medal}` : ''}`, recText));
      if (this.run?.mission.id === m.id) b.classList.add('current');
      b.addEventListener('click', () => this.start(m));
      li.append(b);
      return li;
    }));
  }

  /** Empieza una misión (o la vuelve a empezar). */
  start(base: Mission) {
    const s = this.host.state();
    let m: Mission | null = base;
    if (base.random) {
      m = makeTaxi(this.host.city, this.host.snap, s.x, s.z);
      if (!m) return this.host.toast('No hay ningún hotel cerca: muévete un poco y prueba otra vez');
    }
    if (m.start) {
      if (!this.host.startAt(m.need === 'drive' ? 'drive' : 'walk', m.start.x, m.start.z, m.start.faceX, m.start.faceZ))
        return this.host.toast('No se pudo llegar a la salida de la misión');
    } else if (m.need === 'drive' && s.mode !== 'drive') {
      const t = m.stops[0];
      if (!this.host.startAt('drive', s.x, s.z, t?.x ?? s.x, t?.z ?? s.z + 1))
        return this.host.toast('No hay ninguna calzada cerca para empezar en coche');
    } else if (s.mode === 'aerial') {
      const t = m.stops[0];
      this.host.startAt('walk', s.x, s.z, t?.x ?? s.x, t?.z ?? s.z + 1);
    }
    this.run = new MissionRun(m);
    this.toggleMenu(false);
    this.show(m.limit != null ? '¡Ya!' : m.title, m.brief, 4);
    this.uiTimer = Infinity;
  }

  /** Dónde está el haz del objetivo (solo vale con `marker.visible`). */
  get target(): { x: number; z: number } { return this.beam.position; }

  quit() {
    if (!this.run) return;
    this.run = null;
    this.show('Misión abandonada', 'Pulsa M para elegir otra.', 2.5);
    this.refresh();
  }

  /** Avisar cuando el jugador usa un atajo (vista aérea, saltar a un lugar). */
  shortcut() {
    if (this.run) this.handle(this.run.shortcut());
  }

  private show(title: string, text: string, seconds: number, cls = '') {
    this.banner.className = `mission-banner ${cls}`.trim();
    (this.banner.querySelector('strong') as HTMLElement).textContent = title;
    (this.banner.querySelector('p') as HTMLElement).textContent = text;
    this.banner.hidden = false;
    this.bannerTimer = seconds;
  }

  private handle(events: MissionEvent[]) {
    const run = this.run;
    if (!run) return;
    for (const e of events) {
      if (e.type === 'stop') {
        if (run.state !== 'running') continue; // el final ya tiene su aviso
        if (e.stop.info) this.show(e.stop.name, e.stop.info, 6, 'info');
        else this.host.toast(`${e.done} / ${e.total} · ${e.stop.name}`);
      } else if (e.type === 'won') {
        const record = addResult(this.records, run.mission.id, e.time, e.medal);
        saveRecords(this.storage, this.records);
        const medal = e.medal ? ` · ${MEDAL_LABEL[e.medal]}` : '';
        const last = run.mission.stops.at(-1), prize = this.host.reward?.(e.medal ?? null) ?? '';
        this.show('Misión completada', `${run.mission.title} en ${fmtTime(e.time)}${medal}${record ? ' · ¡Récord!' : ''}${prize && ` · ${prize}`}${last?.info && !run.mission.anyOrder ? `. ${last.info}` : ''}`, 7, `won ${e.medal ? `medal-${e.medal}` : ''}`);
        this.run = null;
      } else {
        this.show('Misión fallida', `${e.reason}. Pulsa M para intentarlo otra vez.`, 5, 'lost');
        this.run = null;
      }
    }
    if (!this.run) this.refresh();
  }

  private refresh() {
    this.panel.hidden = true;
    this.marker.visible = false;
    if (!this.menu.hidden) this.renderList();
  }

  update(dt: number, camera: THREE.Camera) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.hidden = true;
    }
    const run = this.run;
    if (!run) return;
    const s = this.host.state();
    this.handle(run.update(dt, s.x, s.z, s.mode, s.speed));
    const t = run.target;
    if (!this.run || !t) return;

    // marcador: en una búsqueda, solo la zona hasta entrar en ella
    const searching = t.area != null && !run.inArea;
    const mx = searching ? t.zx ?? t.x : t.x, mz = searching ? t.zz ?? t.z : t.z;
    this.pulse += dt;
    this.marker.visible = true;
    this.beam.visible = this.ring.visible = !searching;
    this.area.visible = this.areaFill.visible = t.area != null;
    const y = surfaceY(t.x, t.z) + 0.15;
    this.beam.position.set(t.x, y, t.z);
    this.beam.scale.set(t.r * 0.35, 1, t.r * 0.35);
    this.ring.position.set(t.x, y, t.z);
    this.ring.scale.setScalar(t.r * (1 + Math.sin(this.pulse * 4) * 0.06));
    if (t.area != null) {
      const ay = surfaceY(t.zx ?? t.x, t.zz ?? t.z) + 0.25;
      this.area.position.set(t.zx ?? t.x, ay, t.zz ?? t.z);
      this.areaFill.position.copy(this.area.position);
      this.area.scale.setScalar(t.area);
      this.areaFill.scale.setScalar(t.area);
    }

    this.uiTimer += dt;
    if (this.uiTimer < 0.1) return;
    this.uiTimer = 0;
    this.panel.hidden = false;
    const m = run.mission;
    $('mission-tag').textContent = m.tag;
    $('mission-title').textContent = m.title;
    $('mission-step').textContent = `${run.done} / ${run.total}`;

    let goal: string, hint = '';
    if (run.wrongMode) goal = m.need === 'drive' ? 'Sube a un coche (F)' : 'Esta misión es a pie: bájate del coche (F)';
    else if (run.needsStop) goal = `Para el coche: ${run.done === 0 ? 'sube' : 'baja'} el cliente`;
    else if (searching) { goal = `Busca ${lowerFirst(t.name)} en la zona naranja`; hint = t.hint ?? ''; }
    else if (t.area != null) { goal = `¡Está aquí cerca! Busca ${lowerFirst(t.name)}`; hint = t.hint ?? ''; }
    else if (m.random) goal = run.done === 0 ? `Recoge al cliente en ${t.name}` : `Lleva al cliente a ${t.name}`;
    else goal = `${m.limit != null ? 'Pasa por' : 'Ve a'} ${t.name}`;
    $('mission-goal').textContent = goal;
    const hintEl = $('mission-hint');
    hintEl.textContent = hint;
    hintEl.hidden = !hint;

    const dist = searching ? Math.max(0, Math.hypot(mx - s.x, mz - s.z) - (t.area ?? 0)) : run.distance;
    $('mission-dist').textContent = searching && dist === 0 ? 'en la zona' : fmtDist(dist);
    const left = run.timeLeft;
    const time = $('mission-time');
    time.textContent = left != null ? fmtTime(Math.ceil(left)) : fmtTime(run.elapsed);
    time.classList.toggle('urgent', left != null && left < 15);
    time.classList.toggle('countdown', left != null);

    // flecha: hacia el objetivo respecto a donde mira la cámara (arriba = de frente)
    camera.getWorldDirection(this.fwd);
    const fl = Math.hypot(this.fwd.x, this.fwd.z) || 1;
    const fx = this.fwd.x / fl, fz = this.fwd.z / fl;
    const dx = mx - camera.position.x, dz = mz - camera.position.z;
    const angle = Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz);
    $('mission-arrow').style.transform = `rotate(${angle.toFixed(3)}rad)`;
  }
}
