import * as THREE from 'three';

/** Texturas procedurales (sin ficheros externos: licencia limpia y carga instantánea). */

function canvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, height = size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Generador pseudoaleatorio con semilla (las texturas salen siempre iguales). */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Asfalto: gris con grano fino. Escala: 1 repetición = 8 m. */
export function asphalt() {
  return canvas(256, (g, s) => {
    const r = rng(1);
    g.fillStyle = '#bdbdbd';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const v = 150 + r() * 100;
      g.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.35})`;
      g.fillRect(r() * s, r() * s, 1 + r() * 1.5, 1 + r() * 1.5);
    }
    // manchas y parches de reparación
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `rgba(90,90,90,${0.06 + r() * 0.08})`;
      g.beginPath();
      g.ellipse(r() * s, r() * s, 10 + r() * 30, 6 + r() * 20, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Adoquín de granito en hileras. Escala: 1 repetición = 2 m. */
export function cobble() {
  return canvas(256, (g, s) => {
    const r = rng(7);
    g.fillStyle = '#6f675c';
    g.fillRect(0, 0, s, s);
    const rows = 10;
    const h = s / rows;
    for (let row = 0; row < rows; row++) {
      let x = row % 2 ? -h * 0.6 : 0;
      while (x < s) {
        const w = h * (0.9 + r() * 0.7);
        const v = 175 + r() * 50;
        g.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
        roundRect(g, x + 1.5, row * h + 1.5, w - 3, h - 3, 4);
        g.fill();
        x += w;
      }
    }
  });
}

/** Baldosa de acera (losas de piedra clara). Escala: 1 repetición = 2 m. */
export function sidewalk() {
  return canvas(128, (g, s) => {
    const r = rng(3);
    g.fillStyle = '#9d968b';
    g.fillRect(0, 0, s, s);
    const n = 4;
    const c = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 205 + r() * 25;
      g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      g.fillRect(i * c + 1, j * c + 1, c - 2, c - 2);
    }
  });
}

/** Césped con variación. Escala: 1 repetición = 6 m. */
export function grass() {
  return canvas(128, (g, s) => {
    const r = rng(11);
    g.fillStyle = '#d9e6c4';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i++) {
      const v = r();
      g.fillStyle = `rgba(${120 + v * 60},${150 + v * 60},${90 + v * 40},0.45)`;
      g.fillRect(r() * s, r() * s, 1, 2 + r() * 2);
    }
  });
}

// ---------------------------------------------------------------------------
// Edificios. Todas las texturas son casi blancas: el color de cada edificio llega
// por vértice y la textura solo aporta el relieve (sillares, juntas, ventanas).
// ---------------------------------------------------------------------------

/** Grano fino de la piedra o del revoco (puntos claros y oscuros). */
function speckle(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number, n: number, a = 0.12) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(60,45,30,${a * r()})` : `rgba(255,250,240,${a * r()})`;
    g.fillRect(x + r() * w, y + r() * h, 1 + r(), 1 + r());
  }
}

/**
 * Sillería de arenisca de Villamayor en el rectángulo (x, y, w, h): hiladas de altura fija
 * y piezas de largo variable, cada una con su tono y, a veces, la pátina dorada-rojiza
 * típica de Salamanca. Repite sin costuras en horizontal si w es el ancho del lienzo.
 */
function ashlarArea(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number, courses: number) {
  const ch = h / courses;
  g.fillStyle = '#d3c6b1'; // mortero (claro: de lejos no debe leerse como ladrillo)
  g.fillRect(x, y, w, h);
  for (let c = 0; c < courses; c++) {
    const top = y + c * ch;
    let bx = -r() * ch * 2;
    while (bx < w) {
      const bw = ch * (1.3 + r() * 1.5);
      const v = 0.92 + r() * 0.08;
      const ochre = r() < 0.12 ? 0.03 + r() * 0.05 : 0; // pátina rojiza
      const R = Math.round(255 * v), G = Math.round(255 * v * (0.975 - ochre)), B = Math.round(255 * v * (0.93 - ochre * 2));
      g.fillStyle = `rgb(${R},${G},${B})`;
      for (const dx of [0, w]) g.fillRect(x + bx + 1 - dx, top + 1, bw - 2, ch - 2); // envuelve en x
      // luz en la arista superior y sombra en la inferior: da volumen sin normal map
      g.fillStyle = 'rgba(255,255,255,0.18)';
      for (const dx of [0, w]) g.fillRect(x + bx + 1 - dx, top + 1, bw - 2, 1.5);
      g.fillStyle = 'rgba(70,50,30,0.12)';
      for (const dx of [0, w]) g.fillRect(x + bx + 1 - dx, top + ch - 2.5, bw - 2, 1.5);
      bx += bw;
    }
  }
  speckle(g, r, x, y, w, h, (w * h) / 18);
}

/** Revoco liso con manchas suaves de humedad y grano. */
function plasterArea(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number) {
  g.fillStyle = '#f7f4ee';
  g.fillRect(x, y, w, h);
  for (let i = 0; i < 10; i++) { // manchas difusas, sin bordes
    const cx = x + r() * w, cy = y + r() * h, rad = 15 + r() * 45;
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
    grd.addColorStop(0, `rgba(120,100,80,${0.04 + r() * 0.04})`);
    grd.addColorStop(1, 'rgba(120,100,80,0)');
    g.fillStyle = grd;
    g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  speckle(g, r, x, y, w, h, (w * h) / 30, 0.08);
}

/** Ladrillo visto (bloques de los años 60-80). */
function brickArea(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number, rows: number) {
  const rh = h / rows;
  g.fillStyle = '#d9cfc2';
  g.fillRect(x, y, w, h);
  for (let row = 0; row < rows; row++) {
    const bw = rh * 3.4;
    for (let bx = row % 2 ? -bw / 2 : 0; bx < w; bx += bw) {
      const v = 0.85 + r() * 0.12;
      g.fillStyle = `rgb(${Math.round(225 * v)},${Math.round(140 * v)},${Math.round(105 * v)})`;
      g.fillRect(x + bx + 0.8, y + row * rh + 0.8, bw - 1.6, rh - 1.6);
    }
  }
  speckle(g, r, x, y, w, h, (w * h) / 25, 0.1);
}

/** Cristal oscuro con reflejo del cielo. */
function glass(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = '#34323a';
  g.fillRect(x, y, w, h);
  const grd = g.createLinearGradient(x, y, x + w, y + h);
  grd.addColorStop(0, 'rgba(205,222,236,0.55)');
  grd.addColorStop(0.55, 'rgba(120,140,160,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0.04)');
  g.fillStyle = grd;
  g.fillRect(x, y, w, h);
}

/** Balcón de forja: pletina, barrotes y pasamanos. */
function ironBalcony(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = 'rgba(70,64,58,0.9)';
  g.fillRect(x - 4, y + h, w + 8, 7); // losa
  g.fillStyle = 'rgba(28,24,22,0.9)';
  g.fillRect(x - 2, y, w + 4, 2.5);
  for (let bx = x; bx <= x + w; bx += 6) g.fillRect(bx, y, 1.6, h);
  g.fillRect(x - 2, y + h - 3, w + 4, 2);
}

/**
 * Celda de fachada: 256 px = un vano (4 m) × una planta (3,3 m). Cada textura de fachada es
 * un mosaico de 2 × 2 celdas con huecos distintos (contraventanas cerradas, cortinas, macetas,
 * persiana bajada...), así la repetición se rompe cada 8 m y cada 2 plantas, no en cada ventana.
 */
const CELL = 256;
const CELL_COURSES = 6; // hiladas de ~0,55 m por planta
/** Vanos y plantas por textura de fachada (ver extrude en city.ts). */
export const FACADE_CELLS = 2;

export type FacadeKind = 'oldBalcony' | 'oldWindow' | 'oldPlaster' | 'plaster' | 'brick';

/**
 * Hondura del hueco: el muro tiene ~40 cm, así que el dintel y una jamba proyectan sombra
 * dentro del vano (luz desde arriba a la izquierda, como el sol de la escena por la tarde).
 */
function reveal(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, depth = 9) {
  g.fillStyle = 'rgba(20,14,8,0.55)';
  g.fillRect(x, y, w, depth);
  g.fillStyle = 'rgba(20,14,8,0.35)';
  g.fillRect(x, y + depth, Math.max(3, depth * 0.6), h - depth);
  // borde de luz en la jamba derecha
  g.fillStyle = 'rgba(255,245,225,0.18)';
  g.fillRect(x + w - 2, y + depth, 2, h - depth);
}

/** Cortina o visillo tras el cristal (tono claro, con pliegues). */
function curtain(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number, h: number) {
  const tones = ['236,228,210', '214,196,170', '200,170,150', '226,220,226'];
  const t = tones[Math.floor(r() * tones.length)];
  g.fillStyle = `rgba(${t},0.78)`;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.08)';
  for (let xx = x + 3; xx < x + w; xx += 6) g.fillRect(xx, y, 2, h);
}

/** Contraventana de lamas cerrada. */
function shutter(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  for (let yy = y + 5; yy < y + h; yy += 7) g.fillRect(x + 2, yy, w - 4, 2);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(x + w / 2 - 1, y, 2, h);
}

/** Macetas con geranios en la losa del balcón. */
function flowerPots(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, w: number) {
  for (let px = x + 4; px < x + w - 14; px += 18 + r() * 10) {
    g.fillStyle = '#9a5236';
    g.fillRect(px, y - 10, 12, 10);
    g.fillStyle = 'rgba(60,110,50,0.95)';
    g.beginPath();
    g.ellipse(px + 6, y - 14, 9, 6, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = r() < 0.5 ? '#c8323a' : '#e06a8a';
    for (let k = 0; k < 4; k++) g.fillRect(px + r() * 12, y - 19 + r() * 8, 3, 3);
  }
}

/** Ventana o balcón del casco: recercado de piedra, carpintería de madera y vidrio. */
function oldOpening(g: CanvasRenderingContext2D, r: () => number, ox: number, oy: number, balcony: boolean, variant: number) {
  const wood = variant === 3 ? '#3f4a3a' : '#5b4030'; // alguna carpintería pintada de verde
  if (balcony) {
    const x = ox + 90, y = oy + 46, w = 76, h = 168;
    g.fillStyle = 'rgba(255,248,232,0.75)'; // recercado
    g.fillRect(x - 9, y - 9, w + 18, h + 9);
    g.fillStyle = 'rgba(255,248,232,0.9)'; // guardapolvo
    g.fillRect(x - 16, y - 20, w + 32, 11);
    g.fillStyle = 'rgba(80,60,40,0.35)';
    g.fillRect(x - 16, y - 9, w + 32, 3);
    g.fillStyle = wood;
    g.fillRect(x, y, w, h);
    glass(g, x + 6, y + 6, w / 2 - 9, h - 12);
    glass(g, x + w / 2 + 3, y + 6, w / 2 - 9, h - 12);
    if (variant === 1) shutter(g, x + 4, y + 4, w - 8, h - 8, wood);
    if (variant === 2) { curtain(g, r, x + 6, y + 6, w / 2 - 9, h - 12); curtain(g, r, x + w / 2 + 3, y + 6, w / 2 - 9, h - 12); }
    reveal(g, x, y, w, h, 10);
    if (variant !== 1) flowerPots(g, r, x - 10, y + h - 2, w + 20);
    ironBalcony(g, x - 12, y + h - 52, w + 24, 52);
    // sombra de la losa del balcón sobre el muro
    g.fillStyle = 'rgba(30,20,10,0.22)';
    g.fillRect(x - 12, y + h + 7, w + 30, 6);
  } else {
    const x = ox + 96, y = oy + 62, w = 64, h = 110;
    g.fillStyle = 'rgba(255,248,232,0.8)';
    g.fillRect(x - 10, y - 10, w + 20, h + 20);
    g.fillStyle = 'rgba(230,220,200,1)'; // alféizar
    g.fillRect(x - 14, y + h + 8, w + 28, 8);
    g.fillStyle = 'rgba(70,50,30,0.4)';
    g.fillRect(x - 14, y + h + 16, w + 28, 4);
    g.fillStyle = wood;
    g.fillRect(x, y, w, h);
    glass(g, x + 5, y + 5, w / 2 - 7, h - 10);
    glass(g, x + w / 2 + 2, y + 5, w / 2 - 7, h - 10);
    if (variant === 1) shutter(g, x + 3, y + 3, w - 6, h - 6, wood);
    else {
      if (variant === 2) { curtain(g, r, x + 5, y + 5, w / 2 - 7, h - 10); curtain(g, r, x + w / 2 + 2, y + 5, w / 2 - 7, h - 10); }
      g.fillStyle = wood; // contraventanas abiertas
      g.fillRect(x - 34, y, 22, h);
      g.fillRect(x + w + 12, y, 22, h);
      g.fillStyle = 'rgba(0,0,0,0.2)';
      for (let yy = y + 6; yy < y + h; yy += 8) { g.fillRect(x - 32, yy, 18, 2); g.fillRect(x + w + 14, yy, 18, 2); }
    }
    reveal(g, x, y, w, h, 9);
    if (variant === 0) flowerPots(g, r, x - 6, y + h + 8, w + 12);
  }
}

/** Ventana del ensanche: aluminio con persiana enrollable (más o menos bajada). */
function modernOpening(g: CanvasRenderingContext2D, r: () => number, ox: number, oy: number, terrace: boolean, variant: number) {
  const blind = [44, 100, 18, 70][variant]; // alto de la persiana bajada, en px
  if (!terrace) {
    const x = ox + 50, y = oy + 70, w = 156, h = 112;
    g.fillStyle = 'rgba(235,230,220,1)'; // vierteaguas
    g.fillRect(x - 8, y + h, w + 16, 8);
    g.fillStyle = 'rgba(60,50,40,0.3)';
    g.fillRect(x - 8, y + h + 8, w + 16, 3);
    g.fillStyle = '#c9c7c2';
    g.fillRect(x, y, w, h);
    glass(g, x + 5, y + 5, w / 2 - 7, h - 10);
    glass(g, x + w / 2 + 2, y + 5, w / 2 - 7, h - 10);
    if (variant === 2) curtain(g, r, x + 5, y + 5, w - 10, h - 10);
    g.fillStyle = '#d8d3c9';
    g.fillRect(x, y, w, blind);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let yy = y + 3; yy < y + blind; yy += 5) g.fillRect(x, yy, w, 1.2);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x, y + blind, w, 2);
    reveal(g, x, y, w, h, 6);
    g.fillStyle = '#bdb8ae'; // cajón
    g.fillRect(x - 4, y - 12, w + 8, 12);
    if (variant === 3) { // aparato de aire acondicionado bajo la ventana
      g.fillStyle = '#e8e8e4';
      g.fillRect(x + w - 60, y + h + 22, 52, 30);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.beginPath();
      g.arc(x + w - 34, y + h + 37, 11, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    const x = ox + 60, y = oy + 60, w = 136, h = 132;
    g.fillStyle = '#b8b2a8';
    g.fillRect(x, y, w, h);
    glass(g, x + 5, y + 5, w / 2 - 7, h - 10);
    glass(g, x + w / 2 + 2, y + 5, w / 2 - 7, h - 10);
    if (variant === 2) curtain(g, r, x + 5, y + 5, w - 10, h - 10);
    g.fillStyle = '#d8d3c9';
    g.fillRect(x, y, w, blind * 0.8);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let yy = y + 3; yy < y + blind * 0.8; yy += 5) g.fillRect(x, yy, w, 1.2);
    // terraza hundida: sombra fuerte del forjado de arriba
    g.fillStyle = 'rgba(20,15,10,0.45)';
    g.fillRect(x - 10, y - 10, w + 20, 18);
    g.fillStyle = '#e9e4da';
    g.fillRect(x - 10, y - 10, w + 20, 6);
    g.fillStyle = 'rgba(225,215,200,0.97)'; // antepecho de obra
    g.fillRect(x - 10, y + h - 44, w + 20, 44);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(x - 10, y + h - 44, w + 20, 3);
    if (variant === 0) { // ropa tendida o toldo
      g.fillStyle = '#5d7d93';
      g.fillRect(x - 6, y - 4, w + 12, 26);
      g.fillStyle = 'rgba(255,255,255,0.3)';
      for (let xx = x - 6; xx < x + w + 6; xx += 20) g.fillRect(xx, y - 4, 10, 26);
    }
  }
}

/**
 * Fachadas por tipo. Casco histórico: sillería con balcón de forja o ventana con recercado,
 * o revoco pintado con huecos tradicionales. Ensanche: revoco con persiana, o ladrillo visto.
 */
export function facade(kind: FacadeKind) {
  const S = CELL * FACADE_CELLS;
  return canvas(S, (g, s) => {
    const r = rng(kind.length * 31 + 5);
    if (kind === 'oldBalcony' || kind === 'oldWindow') ashlarArea(g, r, 0, 0, s, s, CELL_COURSES * FACADE_CELLS);
    else if (kind === 'brick') brickArea(g, r, 0, 0, s, s, 26 * FACADE_CELLS);
    else plasterArea(g, r, 0, 0, s, s);

    for (let cy = 0; cy < FACADE_CELLS; cy++) for (let cx = 0; cx < FACADE_CELLS; cx++) {
      const ox = cx * CELL, oy = cy * CELL;
      const variant = (cx + cy * 2 + (kind === 'oldWindow' ? 1 : 0)) % 4;
      if (kind === 'oldBalcony') oldOpening(g, r, ox, oy, true, variant);
      else if (kind === 'oldWindow') oldOpening(g, r, ox, oy, false, variant);
      else if (kind === 'oldPlaster') oldOpening(g, r, ox, oy, cy === 0 || cx === 1, variant);
      else modernOpening(g, r, ox, oy, kind === 'brick', variant);
      // línea de forjado / imposta
      g.fillStyle = 'rgba(70,55,40,0.14)';
      g.fillRect(ox, oy + CELL - 7, CELL, 7);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(ox, oy + CELL - 9, CELL, 2);
    }
    // churretes bajo los alféizares y suciedad suave: rompen el aspecto de "recién pintado"
    for (let i = 0; i < 14; i++) {
      const x = r() * s, y = r() * s, h = 30 + r() * 90;
      const grd = g.createLinearGradient(0, y, 0, y + h);
      grd.addColorStop(0, `rgba(70,55,40,${0.05 + r() * 0.06})`);
      grd.addColorStop(1, 'rgba(70,55,40,0)');
      g.fillStyle = grd;
      g.fillRect(x, y, 6 + r() * 14, h);
    }
  });
}

/** Paño ciego de sillería. Escala: 1 repetición = 3 m × 3 m. Monumentos y esquinas del casco. */
export function ashlar() {
  return canvas(256, (g, s) => ashlarArea(g, rng(21), 0, 0, s, s, 6));
}

/** Paño ciego de revoco. Escala: 1 repetición = 3 m × 3 m. */
export function plaster() {
  return canvas(128, (g, s) => plasterArea(g, rng(23), 0, 0, s, s));
}

/** Teja árabe en canales. Escala: 1 repetición = 2 m. */
export function roofTiles() {
  return canvas(256, (g, s) => {
    const r = rng(29);
    g.fillStyle = '#a89a8c';
    g.fillRect(0, 0, s, s);
    const cols = 12, rows = 6;
    const cw = s / cols, rh = s / rows;
    for (let row = 0; row < rows; row++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw, y = row * rh;
        const v = 0.86 + r() * 0.14;
        const grd = g.createLinearGradient(x, 0, x + cw, 0); // teja curva: luz en el lomo
        grd.addColorStop(0, `rgba(${Math.round(190 * v)},${Math.round(180 * v)},${Math.round(170 * v)},1)`);
        grd.addColorStop(0.45, `rgba(${Math.round(255 * v)},${Math.round(248 * v)},${Math.round(238 * v)},1)`);
        grd.addColorStop(1, `rgba(${Math.round(175 * v)},${Math.round(165 * v)},${Math.round(155 * v)},1)`);
        g.fillStyle = grd;
        g.fillRect(x + 1, y, cw - 2, rh);
        g.fillStyle = 'rgba(40,25,15,0.28)'; // sombra del solape
        g.fillRect(x + 1, y + rh - 4, cw - 2, 4);
        if (r() < 0.08) { // líquenes amarillos, frecuentes en los tejados viejos
          g.fillStyle = 'rgba(230,215,120,0.35)';
          g.beginPath();
          g.ellipse(x + cw / 2, y + rh * r(), 3 + r() * 5, 2 + r() * 4, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  });
}

/** Azotea: tela asfáltica / grava. Escala: 1 repetición = 4 m. */
export function flatRoof() {
  return canvas(128, (g, s) => {
    const r = rng(31);
    g.fillStyle = '#ebe8e3';
    g.fillRect(0, 0, s, s);
    speckle(g, r, 0, 0, s, s, 2500, 0.25);
    g.fillStyle = 'rgba(0,0,0,0.06)';
    g.fillRect(0, s / 2, s, 1); // juntas de la impermeabilización
    g.fillRect(s / 2, 0, 1, s);
  });
}

/**
 * Planta baja: dos locales distintos uno junto a otro (celda = 2 × 4 m de ancho × 3,6 m),
 * con zócalo de granito, rótulo o toldo y portal de vecinos de madera.
 */
export function shopfront() {
  const s = CELL;
  return canvas(s * 2, (g) => {
    const r = rng(37);
    ashlarArea(g, r, 0, 0, s * 2, s, 6);
    g.fillStyle = 'rgba(120,115,110,0.9)'; // zócalo de granito
    g.fillRect(0, s - 20, s * 2, 20);
    speckle(g, r, 0, s - 20, s * 2, 20, 600, 0.3);
    const awnings = ['#7b2d26', '#2f5a3e'];
    for (let k = 0; k < 2; k++) {
      const ox = k * s;
      if (k === 1) {
        // portal de vecinos: puerta de madera con montante de cristal
        g.fillStyle = 'rgba(255,248,232,0.8)';
        g.fillRect(ox + 150, 54, 84, s - 54 - 20);
        g.fillStyle = '#4a3020';
        g.fillRect(ox + 160, 96, 64, s - 96 - 20);
        glass(g, ox + 160, 64, 64, 28);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(ox + 166, 104, 24, 100);
        g.fillRect(ox + 194, 104, 24, 100);
        g.fillStyle = '#c9a85a';
        g.fillRect(ox + 186, 160, 4, 10);
        // escaparate estrecho al lado
        g.fillStyle = '#2f3134';
        g.fillRect(ox + 18, 72, 116, 164);
        glass(g, ox + 26, 80, 100, 148);
        g.fillStyle = 'rgba(255,236,190,0.3)';
        g.fillRect(ox + 26, 160, 100, 68);
        g.fillStyle = '#1f2a3a'; // rótulo
        g.fillRect(ox + 14, 40, 124, 24);
        g.fillStyle = 'rgba(240,220,160,0.85)';
        g.fillRect(ox + 34, 49, 84, 6);
        continue;
      }
      g.fillStyle = '#2f3134';
      g.fillRect(ox + 30, 72, 196, 164); // hueco
      glass(g, ox + 38, 80, 86, 148);
      glass(g, ox + 132, 80, 86, 148);
      g.fillStyle = 'rgba(255,236,190,0.28)'; // interior iluminado
      g.fillRect(ox + 38, 150, 180, 78);
      g.fillStyle = 'rgba(0,0,0,0.3)'; // género en el escaparate
      for (let i = 0; i < 6; i++) g.fillRect(ox + 46 + i * 28, 196 - r() * 30, 16, 40);
      g.fillStyle = awnings[k]; // toldo
      g.fillRect(ox + 22, 38, 212, 28);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      for (let x = 22; x < 234; x += 24) g.fillRect(ox + x, 38, 12, 28);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(ox + 22, 66, 212, 6);
    }
  }, s);
}

/**
 * Soportales de la Plaza Mayor: arco de medio punto sobre pilares de sillería, con la
 * galería en sombra detrás. Celda = 4 m × 3,6 m (la misma que el escaparate).
 */
export function arcade() {
  return canvas(CELL, (g, s) => {
    const r = rng(41);
    ashlarArea(g, r, 0, 0, s, s, 6);
    const x0 = 34, x1 = s - 34, rad = (x1 - x0) / 2, spring = 120, cx = s / 2;
    // dovelas: anillo más claro alrededor del arco
    g.fillStyle = 'rgba(255,248,232,0.7)';
    g.beginPath();
    g.arc(cx, spring, rad + 12, Math.PI, 0);
    g.lineTo(x1 + 12, s);
    g.lineTo(x0 - 12, s);
    g.closePath();
    g.fill();
    // hueco del arco: galería en sombra, más clara hacia el suelo
    const grd = g.createLinearGradient(0, spring - rad, 0, s);
    grd.addColorStop(0, '#2c2620');
    grd.addColorStop(0.6, '#4a3f33');
    grd.addColorStop(1, '#7a6a55');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(cx, spring, rad, Math.PI, 0);
    g.lineTo(x1, s);
    g.lineTo(x0, s);
    g.closePath();
    g.fill();
    // escaparate al fondo de la galería
    g.fillStyle = 'rgba(255,226,170,0.22)';
    g.fillRect(cx - 50, spring - 10, 100, s - spring - 10);
    // clave del arco e imposta de los pilares
    g.fillStyle = 'rgba(255,250,238,0.9)';
    g.fillRect(cx - 8, spring - rad - 14, 16, 18);
    g.fillRect(x0 - 16, spring - 4, 20, 8);
    g.fillRect(x1 - 4, spring - 4, 20, 8);
  });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/**
 * Fachada fotográfica horneada (scripts/bake-facades.mjs). a y b son los extremos del muro en
 * metros locales, izquierdo y derecho vistos desde la calle; height, la altura que cubre la foto
 * desde el suelo; uv, su rectángulo en el atlas [u0, v0, u1, v1] (v0 abajo).
 */
export interface BakedFace {
  /** Tramos [inicio, fin, vuelo en metros], los extremos son fracciones de la foto. */
  balconies?: { floors: number; spans: [number, number, number][]; rail?: string; panel?: string };
  name: string;
  a: [number, number];
  b: [number, number];
  /** Altura del borde inferior de la foto sobre el suelo (m). */
  base: number;
  height: number;
  uv: [number, number, number, number];
  source: string;
  license: string;
}

const isPair = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

/** Descarta entradas mal formadas en lugar de romper la carga de la ciudad. */
export function validFaces(entries: unknown): BakedFace[] {
  if (!Array.isArray(entries)) return [];
  return entries.filter((e): e is BakedFace =>
    e != null && typeof e === 'object' && isPair(e.a) && isPair(e.b) && Number.isFinite(e.height) && e.height > 0 && Number.isFinite(e.base) && e.base >= 0 &&
    Array.isArray(e.uv) && e.uv.length === 4 && e.uv.every((v: unknown) => Number.isFinite(v) && (v as number) >= 0 && (v as number) <= 1));
}

/** Quita enlaces y notas entre paréntesis: «Autor, Sitio (recorte…) https://…» → «Autor, Sitio». */
const brief = (s: string) => s.replace(/\s*https?:\/\/\S+/g, '').replace(/\s*\([^)]*\)/g, '').trim();

/**
 * Atribución de las fotos (las licencias CC BY y BY-SA la exigen). `short` cabe en el pie de
 * la pantalla: autor y licencia, sin repetir. `full` lleva la fuente completa de cada foto.
 */
export function facadeCredits(faces: readonly BakedFace[]) {
  const short = new Map<string, Set<string>>(), full = new Set<string>();
  for (const f of faces) {
    if (!f.source || !f.license) continue;
    full.add(`${f.source} (${f.license})`);
    const who = brief(f.source);
    if (!short.has(who)) short.set(who, new Set());
    short.get(who)!.add(brief(f.license));
  }
  return {
    short: [...short].map(([who, lic]) => `${who} (${[...lic].join(', ')})`).join('; '),
    full: [...full].join('\n'),
  };
}

/** Rutas de las láminas del atlas según facades/pages.json; sin índice válido, solo la principal. */
export function facadePages(index: unknown): string[] {
  if (!Array.isArray(index)) return ['facades/'];
  return index.filter((p): p is string => typeof p === 'string' && /^facades\/([a-z0-9-]+\/)?$/.test(p));
}

export async function loadFacades(entries: unknown, path = 'facades/') {
  const faces = validFaces(entries);
  if (!faces.length) return;
  const loader = new THREE.TextureLoader().setPath(path);
  const [map, normalMap] = await Promise.all(['color.webp', 'normal.webp'].map(file => loader.loadAsync(file)));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = normalMap.anisotropy = 4;
  return { map, normalMap, faces };
}

export type FacadeAtlas = Awaited<ReturnType<typeof loadFacades>>;
