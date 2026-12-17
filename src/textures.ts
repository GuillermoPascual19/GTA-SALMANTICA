import * as THREE from 'three';

/** Texturas procedurales (sin ficheros externos: licencia limpia y carga instantánea). */

function canvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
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

/** Fachada: celda = una planta (3,3 m) por un vano (4 m). Ventana con balcón y contraventanas. */
export function facade() {
  return canvas(128, (g, s) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(0, s - 6, s, 6); // línea de forjado
    // contraventanas
    g.fillStyle = 'rgba(90,60,40,0.35)';
    g.fillRect(34, 28, 10, 62);
    g.fillRect(84, 28, 10, 62);
    // hueco
    g.fillStyle = '#3d3a40';
    g.fillRect(44, 28, 40, 62);
    // reflejo del cristal
    const grd = g.createLinearGradient(44, 28, 84, 90);
    grd.addColorStop(0, 'rgba(200,220,235,0.55)');
    grd.addColorStop(0.5, 'rgba(120,140,160,0.15)');
    grd.addColorStop(1, 'rgba(255,255,255,0.05)');
    g.fillStyle = grd;
    g.fillRect(47, 31, 15, 56);
    g.fillRect(66, 31, 15, 56);
    // dintel y balcón de forja
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(40, 22, 48, 6);
    g.fillStyle = 'rgba(30,25,22,0.8)';
    g.fillRect(38, 88, 52, 4);
    for (let x = 40; x < 90; x += 5) g.fillRect(x, 76, 1.5, 12);
    g.fillRect(38, 75, 52, 2);
  });
}

/** Planta baja: escaparate con toldo o portal. Celda = 4 m × 3,6 m. */
export function shopfront() {
  return canvas(128, (g, s) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, s - 10, s, 10); // zócalo
    g.fillStyle = '#2f3134';
    g.fillRect(16, 34, 96, 84); // hueco
    const grd = g.createLinearGradient(16, 34, 112, 118);
    grd.addColorStop(0, 'rgba(255,236,190,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = grd;
    g.fillRect(20, 38, 40, 76);
    g.fillRect(66, 38, 42, 76);
    g.fillStyle = '#7b2d26';
    g.fillRect(10, 18, 108, 14); // toldo / rótulo
    g.fillStyle = 'rgba(255,255,255,0.25)';
    for (let x = 10; x < 118; x += 12) g.fillRect(x, 18, 6, 14);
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
