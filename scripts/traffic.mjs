// Semáforos, pasos de peatones y cedas a partir de los nodos de OSM y de las vías que pasan por ellos.
// Todo sale ya resuelto (dónde se para y en qué sentido) para que el juego no tenga que reconstruir la topología.

const CAR = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street)(_link)?$/;
const MERGE_M = 40; // semáforos a menos de esta distancia los gobierna el mismo regulador
/** Tipos de resalto de OSM que se construyen. */
const HUMP = { table: 'paso', bump: 'lomo', hump: 'lomo', cushion: 'lomo', dip: 'baden', rumble_strip: 'bandas' };
const round = (v) => Math.round(v * 100) / 100;

/**
 * @param {any[]} els elementos de OSM (vías con `nodes` y nodos con `tags`)
 * @param {(lat: number, lon: number) => number[]} project
 * @param {Map<number, { w: number, o: number }>} roads ancho y sentido de cada vía de coches por id
 */
export function trafficNodes(els, project, roads) {
  const at = new Map(); // nodo -> pasos de vía
  for (const el of els) {
    if (el.type !== 'way' || !CAR.test(el.tags?.highway ?? '') || !roads.has(el.id) || !el.nodes) continue;
    const { w, o } = roads.get(el.id), pts = el.geometry.map((g) => project(g.lat, g.lon));
    el.nodes.forEach((id, i) => {
      if (!at.has(id)) at.set(id, []);
      at.get(id).push({ nodes: el.nodes, pts, i, w, o, ring: el.tags.junction === 'roundabout' });
    });
  }
  /** Brazos de un nodo: hacia dónde sale cada tramo y si por él se puede llegar (`in`). */
  const arms = (id) => (at.get(id) ?? []).flatMap((s) => [-1, 1].flatMap((d) => {
    const q = s.pts[s.i + d];
    if (!q) return [];
    const [x, z] = s.pts[s.i], len = Math.hypot(q[0] - x, q[1] - z);
    if (len < 0.01) return [];
    return [{ s, d, ux: (q[0] - x) / len, uz: (q[1] - z) / len, len, in: s.o === 0 || s.o === -d }];
  }));
  /** Metros hasta el primer cruce andando desde el nodo por un brazo (Infinity si no hay ninguno cerca). */
  const toJunction = (a) => {
    let m = 0;
    for (let i = a.s.i + a.d; a.s.pts[i]; i += a.d) {
      m += Math.hypot(a.s.pts[i][0] - a.s.pts[i - a.d][0], a.s.pts[i][1] - a.s.pts[i - a.d][1]);
      if (arms(a.s.nodes[i]).length > 2) return m;
      if (m > 60) break;
    }
    return Infinity;
  };

  const signals = [], crossings = [], yields = [];
  for (const el of els) {
    if (el.type !== 'node' || !at.has(el.id)) continue;
    const t = el.tags ?? {}, list = arms(el.id);
    if (!list.length) continue;
    const [x, z] = project(el.lat, el.lon);
    if (t.highway === 'crossing' && t.crossing !== 'unmarked' && t['crossing:markings'] !== 'no') {
      const a = list[0];
      crossings.push({ p: [round(x), round(z)], u: [round(a.ux), round(a.uz)], w: Math.max(...list.map((l) => l.s.w)), ...(t.crossing === 'traffic_signals' ? { s: 1 } : {}) });
    } else if (t.highway === 'traffic_signals' || t.highway === 'give_way' || t.highway === 'stop') {
      let from = list.filter((a) => a.in); // brazos por los que se llega
      let back = 0;
      if (list.length > 2) back = Math.max(...list.map((a) => a.s.w)) / 2 + 5.5; // nodo en el centro del cruce
      else {
        const dir = t['traffic_signals:direction'] ?? t.direction;
        if (from.length > 1 && (dir === 'forward' || dir === 'backward')) from = from.filter((a) => a.d === (dir === 'forward' ? -1 : 1));
        else if (from.length > 1) {
          // sin sentido indicado: manda el cruce más cercano; si no hay, es un paso de peatones y para a todos
          const [a, b] = list, da = toJunction(a), db = toJunction(b);
          if (da !== db) from = from.filter((q) => q === (da < db ? b : a));
        }
      }
      for (const a of from) {
        const k = Math.min(back, a.len * 0.9);
        const out = { p: [round(x + a.ux * k), round(z + a.uz * k)], d: [round(-a.ux), round(-a.uz)], w: a.s.w, o: a.s.o === 0 ? 0 : 1 };
        if (t.highway === 'traffic_signals') signals.push(out);
        else yields.push(out);
      }
    }
  }
  // entradas de glorieta: OSM casi nunca pone el ceda, pero siempre lo hay, justo antes del anillo
  for (const id of at.keys()) {
    const ring = at.get(id).filter((s) => s.ring);
    if (!ring.length) continue;
    const back = Math.max(...ring.map((s) => s.w)) / 2 + 0.8;
    for (const a of arms(id)) {
      if (a.s.ring || !a.in) continue;
      // se retrocede por la vía de entrada, que puede empezar con tramos muy cortos
      let i = a.s.i, left = back, q = null;
      for (; a.s.pts[i + a.d]; i += a.d) {
        const [x0, z0] = a.s.pts[i], [x1, z1] = a.s.pts[i + a.d], l = Math.hypot(x1 - x0, z1 - z0);
        if (l > left) { q = { p: [round(x0 + ((x1 - x0) * left) / l), round(z0 + ((z1 - z0) * left) / l)], d: [round((x0 - x1) / l), round((z0 - z1) / l)] }; break; }
        left -= l;
      }
      // si ya hay una línea de detención en ese acceso, vale esa
      const stop = q && [...signals, ...yields].some((s) => Math.hypot(s.p[0] - q.p[0], s.p[1] - q.p[1]) < 25 && s.d[0] * q.d[0] + s.d[1] * q.d[1] > 0.7);
      if (q && !stop) yields.push({ ...q, w: a.s.w, o: a.s.o === 0 ? 0 : 1 });
    }
  }
  // resaltos (traffic_calming): los de cualquier vía por la que pasen coches, también las de servicio
  const humps = [];
  const calm = new Map(els.filter((e) => e.type === 'node' && HUMP[e.tags?.traffic_calming]).map((e) => [e.id, HUMP[e.tags.traffic_calming]]));
  if (calm.size) for (const el of els) {
    if (el.type !== 'way' || !(CAR.test(el.tags?.highway ?? '') || el.tags?.highway === 'service') || !roads.has(el.id) || !el.nodes) continue;
    el.nodes.forEach((id, i) => {
      if (!calm.has(id)) return;
      const pts = el.geometry.map((g) => project(g.lat, g.lon)), a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.01) return;
      humps.push({ p: pts[i], u: [round((b[0] - a[0]) / len), round((b[1] - a[1]) / len)], w: roads.get(el.id).w, k: calm.get(id) });
      calm.delete(id); // un nodo que une dos vías sale en las dos
    });
  }
  // reguladores: cada acceso se une al primero que haya cerca; los que se cruzan van en fases distintas
  const heads = [];
  for (const s of signals) {
    let g = heads.findIndex((h) => Math.hypot(h.p[0] - s.p[0], h.p[1] - s.p[1]) < MERGE_M);
    if (g < 0) { g = heads.length; heads.push(s); }
    s.g = g;
    s.f = Math.abs(heads[g].d[0] * s.d[0] + heads[g].d[1] * s.d[1]) > 0.7 ? 0 : 1;
  }
  return { signals, crossings, yields, humps };
}
