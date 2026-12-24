import { parseFicha } from '../src/build/ficha';

/**
 * Taller de fichas: la foto de fachada del Catastro a un lado y el edificio construido al otro, que se rehace al
 * escribir. Guarda en data/fichas.json a través de scripts/fichas-taller.mjs. Las fotos solo se miran, no se copian.
 */
interface Edificio { ref: string; g: number; calle: string | null; nombre?: string; x: number; z: number; ancho: number; alto: number; rumbo: number; plantas: number; ano: number; latlon: [number, number] }
const PHOTO = 'http://ovc.catastro.meh.es/OVCServWeb/OVCWcfLibres/OVCFotoFachada.svc/RecuperarFotoFachadaGet?ReferenciaCatastral=';
const AREA = 130;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const code = $<HTMLInputElement>('code'), street = $<HTMLInputElement>('street'), which = $<HTMLSelectElement>('which');
const view = $<HTMLIFrameElement>('view'), error = $('error');

const { edificios, fichas } = await fetch('/__fichas').then((r) => r.json()) as { edificios: Edificio[]; fichas: Record<string, string> };
let list: Edificio[] = [], at = 0, zone: { x: number; z: number } | null = null, turn = 0, timer = 0;

/** El visor con el entorno del edificio: se aprovecha mientras se sigue en la misma zona. */
async function viewer(e: Edificio) {
  if (!zone || Math.hypot(e.x - zone.x, e.z - zone.z) > AREA / 2) {
    zone = { x: e.x, z: e.z };
    view.src = `/tools/visor.html?cerca=${e.x},${e.z},${AREA}`;
    await new Promise((ok) => view.addEventListener('load', ok, { once: true }));
  }
  for (let i = 0; i < 300 && !view.contentWindow?.front; i++) await new Promise((ok) => setTimeout(ok, 100));
  return view.contentWindow;
}

const problem = (c: string) => { try { if (c && c !== '?') parseFicha(c); return ''; } catch (e) { return (e as Error).message; } };

async function draw(rebuild: boolean) {
  const e = list[at], mine = ++turn, c = code.value.trim();
  if (!e || (error.textContent = problem(c))) return;
  const w = await viewer(e);
  if (mine !== turn || !w?.front) return;
  if (rebuild) w.ficha?.(e.g, c && c !== '?' ? c : null);
  w.front(e);
}

function show() {
  const e = list[at];
  $('title').textContent = e
    ? `${e.calle ?? 'Sin calle'}${e.nombre ? ` · ${e.nombre}` : ''} — ${e.plantas} plantas, ${Math.round(e.ancho)} m, ${e.ano || 'sin año'} · ${at + 1} de ${list.length} · ${Object.keys(fichas).length}/${edificios.length} fichas`
    : 'No queda ningún edificio con ese filtro';
  if (!e) return;
  $<HTMLImageElement>('photo').src = PHOTO + e.ref;
  code.value = fichas[e.ref] ?? '';
  // se mira desde la calle hacia la fachada: el rumbo de la cámara es el contrario (0 = desde el sur, mirando al norte)
  $<HTMLAnchorElement>('sv').href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${e.latlon.map((v) => v.toFixed(6)).join(',')}&heading=${(360 - e.rumbo) % 360}`;
  code.focus();
  void draw(true);
}

function filter() {
  const q = street.value.trim().toLowerCase();
  list = edificios.filter((e) => (!q || (e.calle ?? '').toLowerCase().includes(q))
    && (which.value === 'todos' || (which.value === 'dudas' ? fichas[e.ref] === '?' : !(e.ref in fichas))));
  at = 0;
  show();
}

const go = (d: number) => { if (list[at + d]) { at += d; show(); } };

async function save(ficha: string) {
  const e = list[at];
  if (!e || !ficha || (error.textContent = problem(ficha))) return;
  const r = await fetch('/__fichas', { method: 'PUT', body: JSON.stringify({ ref: e.ref, ficha }) });
  if (!r.ok) { error.textContent = (await r.json()).error; return; }
  fichas[e.ref] = ficha;
  go(1);
}

code.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(() => void draw(true), 350); });
code.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') void save(code.value.trim()); });
$('save').addEventListener('click', () => void save(code.value.trim()));
$('doubt').addEventListener('click', () => void save('?'));
$('prev').addEventListener('click', () => go(-1));
$('next').addEventListener('click', () => go(1));
street.addEventListener('change', filter);
which.addEventListener('change', filter);
filter();
