// ETRS89 / UTM huso 30N (EPSG:25830) -> latitud/longitud (ETRS89 ≈ WGS84 a esta escala).
// Fórmulas de Krüger (serie de Karney de orden 6), precisión submilimétrica.
const a = 6378137;
const f = 1 / 298.257222101; // GRS80
const k0 = 0.9996;
const lon0 = (-3 * Math.PI) / 180; // meridiano central del huso 30
const n = f / (2 - f);
const A = (a / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64 + n ** 6 / 256);
const beta = [
  n / 2 - (2 / 3) * n ** 2 + (37 / 96) * n ** 3 - (1 / 360) * n ** 4 - (81 / 512) * n ** 5 + (96199 / 604800) * n ** 6,
  (1 / 48) * n ** 2 + (1 / 15) * n ** 3 - (437 / 1440) * n ** 4 + (46 / 105) * n ** 5 - (1118711 / 3870720) * n ** 6,
  (17 / 480) * n ** 3 - (37 / 840) * n ** 4 - (209 / 4480) * n ** 5 + (5569 / 90720) * n ** 6,
  (4397 / 161280) * n ** 4 - (11 / 504) * n ** 5 - (830251 / 7257600) * n ** 6,
  (4583 / 161280) * n ** 5 - (108847 / 3991680) * n ** 6,
  (20648693 / 638668800) * n ** 6,
];
const e = Math.sqrt(f * (2 - f));

/** Devuelve [lat, lon] en grados. */
export function utm30ToLatLon(E, N) {
  const xi = N / (k0 * A);
  const eta = (E - 500000) / (k0 * A);
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 6; j++) {
    xi1 -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  const lon = lon0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1));
  // latitud conforme -> geodésica (iteración de punto fijo)
  const tchi = Math.tan(chi);
  let t = tchi;
  for (let i = 0; i < 6; i++) {
    const s = t / Math.sqrt(1 + t * t);
    const sigma = Math.sinh(e * Math.atanh(e * s));
    const tc = t * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + t * t);
    // Newton sobre tc(t) = tchi
    const dt = ((tchi - tc) / Math.sqrt(1 + tc * tc)) * ((1 + (1 - e * e) * t * t) / ((1 - e * e) * Math.sqrt(1 + t * t)));
    t += dt;
  }
  return [(Math.atan(t) * 180) / Math.PI, (lon * 180) / Math.PI];
}
