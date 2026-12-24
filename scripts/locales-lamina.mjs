// Lámina con los locales de una calle tal y como salen en el juego, con la misma numeración que la lista.
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

export async function sheet(list, out = 'test-results/locales/lamina.jpg') {
  const server = await createServer({ server: { port: 5197, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    args: [`--use-angle=${process.env.GL ?? 'swiftshader'}`, '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    page.on('pageerror', (e) => console.error('ERROR', e.message));
    const cx = list.reduce((s, l) => s + l.x, 0) / list.length, cz = list.reduce((s, l) => s + l.z, 0) / list.length;
    const r = Math.min(700, 130 + Math.max(...list.map((l) => Math.hypot(l.x - cx, l.z - cz))));
    await page.goto(`${server.resolvedUrls.local[0]}tools/visor.html?cerca=${cx},${cz},${r}`);
    await page.waitForFunction(() => window.shot, null, { timeout: 180_000 });
    const pics = [];
    for (const l of list) {
      pics.push(await page.evaluate((s) => { window.shot(s); return document.querySelector('canvas').toDataURL('image/jpeg', 0.85); },
        { x: l.x, z: l.z, dist: Math.max(9, Math.hypot(l.x - l.at.x, l.z - l.at.z) + 1), from: (360 - l.rumbo) % 360, up: 1.7, look: 2.6 }));
    }
    const p2 = await browser.newPage({ viewport: { width: 1920, height: 100 } });
    await p2.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;font:600 17px sans-serif}figure{margin:0}img{width:100%;display:block}</style>${pics.map((u, i) => `<figure><figcaption></figcaption><img src="${u}" data-i="${i}"></figure>`).join('')}`);
    await p2.evaluate((names) => document.querySelectorAll('figcaption').forEach((c, i) => { c.textContent = names[i]; }), list.map((l, i) => `${i} ${l.n}`));
    await writeFile(out, await p2.screenshot({ fullPage: true, type: 'jpeg', quality: 85 }));
    console.log(out);
  } finally { await browser.close(); await server.close(); }
}
