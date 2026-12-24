/** ¿Da el edificio a una de estas calles? Trozos del nombre separados por `|`, sin distinguir mayúsculas. */
export const onStreet = (e, names) => names.toLowerCase().split('|').some((n) => (e.calle ?? '').toLowerCase().includes(n.trim()));

/**
 * Ficha estimada para los edificios que nadie ha mirado aún: la de uno revisado que se le parezca en época, plantas y
 * ancho y que esté cerca. Devuelve un mapa de referencia a ficha, siempre el mismo para los mismos datos.
 */
export function estimate(index, fichas) {
  const known = index.filter((e) => fichas[e.ref] && fichas[e.ref] !== '?' && e.ancho >= 3);
  const out = new Map();
  if (known.length < 50) return out;
  const era = (e) => e.ano || 1960;
  for (const e of index) {
    if (fichas[e.ref] && fichas[e.ref] !== '?') continue;
    const best = known.map((k) => ({
      k, d: Math.abs(era(e) - era(k)) / 12 + Math.abs(e.plantas - k.plantas) * 0.8
        + Math.abs(Math.log(Math.max(3, e.ancho) / k.ancho)) * 2.5 + Math.hypot(e.x - k.x, e.z - k.z) / 250 + (e.uso === k.uso ? 0 : 1.5),
    })).sort((a, b) => a.d - b.d).slice(0, 4);
    let h = 7;
    for (const c of e.ref) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    out.set(e.ref, fichas[best[h % best.length].k.ref]);
  }
  return out;
}

/** Los `n` edificios más alejados de todo lo revisado: repartidos, enseñan cómo es cada barrio con pocas fichas. */
export function spread(index, fichas, n) {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const seen = index.filter((e) => e.ref in fichas);
  const left = index.filter((e) => !(e.ref in fichas) && e.ancho >= 5).map((e) => ({ e, d: seen.reduce((m, s) => Math.min(m, dist(e, s)), Infinity) }));
  const out = [];
  while (out.length < n && left.length) {
    let i = 0;
    for (let j = 1; j < left.length; j++) if (left[j].d > left[i].d) i = j;
    const [{ e }] = left.splice(i, 1);
    out.push(e);
    for (const l of left) l.d = Math.min(l.d, dist(l.e, e));
  }
  return out;
}

/** Orden de trabajo de las fichas: calle a calle, de la Plaza Mayor hacia fuera, y dentro de cada calle de punta a punta. */
export function workOrder(index) {
  const streets = new Map();
  for (const e of index) {
    const k = e.calle ?? '(sin calle)';
    if (!streets.has(k)) streets.set(k, []);
    streets.get(k).push(e);
  }
  const near = (l) => l.map((e) => Math.hypot(e.x, e.z)).sort((a, b) => a - b)[Math.floor(l.length / 4)];
  return [...streets.values()].map((l) => {
    // dirección principal de la calle: la de las dos fachadas más alejadas
    const c = l.reduce((a, e) => [a[0] + e.x / l.length, a[1] + e.z / l.length], [0, 0]);
    const far = l.reduce((a, e) => (Math.hypot(e.x - c[0], e.z - c[1]) > Math.hypot(a.x - c[0], a.z - c[1]) ? e : a));
    const dx = far.x - c[0], dz = far.z - c[1];
    return { l: l.sort((a, b) => (a.x - b.x) * dx + (a.z - b.z) * dz), d: near(l) };
  }).sort((a, b) => a.d - b.d).flatMap((s) => s.l);
}
