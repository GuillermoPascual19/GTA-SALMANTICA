// Mide FPS con Playwright en varias escenas fijas (a pie, en coche, vista aérea).
// Uso: npm run build && node scripts/bench-fps.mjs [--gpu] [--secs=6] [--hc=8] [--label=nombre]
// Sin --gpu usa WebGL por software (SwiftShader): sirve para comparar versiones entre sí en la
// misma máquina, no da los FPS reales de un portátil con GPU.
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { setTimeout as wait } from 'node:timers/promises';

import { SHOTS } from './shots.config.mjs';
import { angleArgs, hardwareRenderer, walkView } from './bench-options.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const gpu = process.argv.includes('--gpu');
const secs = Number(arg('secs', 6));
const hc = Number(arg('hc', 8)); // núcleos que "ve" el juego (un portátil normal tiene 8 hilos)
const label = arg('label', 'run');
const query = arg('query', ''); // p. ej. --query=res=1 para fijar la resolución
const PORT = 4174;

let browser;
const server = await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true } });
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${PORT}`); break; } catch { await wait(500); } }
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    headless: !process.argv.includes('--visible'),
    args: angleArgs(gpu, process.env.GL),
  });
  const [vw, vh, dsf] = arg('view', '1536x864x1.25').split('x').map(Number);
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dsf });
  await ctx.addInitScript((n) => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => n }), hc);
  // Contadores de trabajo de la GPU (independientes de lo rápida que sea): llamadas de dibujo
  // y vértices por frame, separando la pasada de sombras (framebuffer propio) de la de pantalla.
  await ctx.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype;
    const c = { calls: 0, verts: 0, shadowCalls: 0, shadowVerts: 0, frames: 0 };
    window.__gl = c;
    let fb = null;
    const bind = P.bindFramebuffer;
    P.bindFramebuffer = function (t, f) { fb = f; return bind.call(this, t, f); };
    const add = (n) => { if (fb) { c.shadowCalls++; c.shadowVerts += n; } else { c.calls++; c.verts += n; } };
    const de = P.drawElements, da = P.drawArrays, dei = P.drawElementsInstanced, dai = P.drawArraysInstanced;
    P.drawElements = function (m, n, t, o) { add(n); return de.call(this, m, n, t, o); };
    P.drawArrays = function (m, f, n) { add(n); return da.call(this, m, f, n); };
    P.drawElementsInstanced = function (m, n, t, o, i) { add(n * i); return dei.call(this, m, n, t, o, i); };
    P.drawArraysInstanced = function (m, f, n, i) { add(n * i); return dai.call(this, m, f, n, i); };
    const raf = window.requestAnimationFrame.bind(window);
    const tick = () => { c.frames++; raf(tick); };
    raf(tick);
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const params = new URLSearchParams(query);
  params.set('bench', '1');
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${PORT}/?${params}`);
  await page.locator('#hud').waitFor({ state: 'visible', timeout: 120_000 });
  const loadS = (Date.now() - t0) / 1000;
  const renderer = await page.evaluate(() => {
    const gl = document.querySelector('#game').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
  });
  console.log(JSON.stringify({ renderer, hardware: hardwareRenderer(renderer) }));
  await wait(2000);

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

  /** Cuenta frames con rAF durante `secs` segundos mientras `act` mueve al jugador. */
  const measure = async (name, act) => {
    await page.evaluate(() => {
      const w = window;
      w.__ft = [];
      let last = performance.now();
      const loop = (t) => { w.__ft.push(t - last); last = t; if (!w.__stop) requestAnimationFrame(loop); };
      w.__stop = false;
      requestAnimationFrame(loop);
    });
    const g0 = await page.evaluate(() => ({ ...window.__gl }));
    const m0 = await metrics();
    await act();
    const m1 = await metrics();
    const g1 = await page.evaluate(() => ({ ...window.__gl, w: document.querySelector('#game').width, h: document.querySelector('#game').height }));
    const nf = Math.max(1, g1.frames - g0.frames);
    const ft = await page.evaluate(() => { window.__stop = true; return window.__ft.slice(2); });
    ft.sort((a, b) => a - b);
    const avg = ft.reduce((s, v) => s + v, 0) / ft.length;
    const wall = m1.Timestamp - m0.Timestamp;
    const r = {
      escena: name,
      fps: +(1000 / avg).toFixed(1),
      p95ms: +ft[Math.floor(ft.length * 0.95)].toFixed(1),
      jsMsPorFrame: +(((m1.ScriptDuration - m0.ScriptDuration) * 1000) / ft.length).toFixed(2),
      llamadas: Math.round((g1.calls - g0.calls) / nf),
      kVerts: Math.round((g1.verts - g0.verts) / nf / 1000),
      sombraLlamadas: Math.round((g1.shadowCalls - g0.shadowCalls) / nf),
      sombraKVerts: Math.round((g1.shadowVerts - g0.shadowVerts) / nf / 1000),
      lienzo: `${g1.w}x${g1.h}`,
      cpuOcupada: +(((m1.TaskDuration - m0.TaskDuration) / wall) * 100).toFixed(0) + '%',
    };
    console.log(JSON.stringify(r));
    return r;
  };
  const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await wait(ms); for (const k of keys) await page.keyboard.up(k); };

  const out = [];
  await page.keyboard.press('Digit1'); await wait(800);
  out.push(await measure('a pie, Plaza Mayor (quieto)', () => wait(secs * 1000)));
  out.push(await measure('a pie, corriendo', () => hold(['KeyW', 'ShiftLeft'], secs * 1000)));
  await page.keyboard.press('Digit2'); await wait(500);
  await page.keyboard.press('KeyF'); await wait(800);
  out.push(await measure('en coche', () => hold(['KeyW'], secs * 1000)));
  await page.keyboard.press('KeyF').catch(() => {});
  await page.keyboard.press('KeyV'); await wait(1500);
  out.push(await measure('vista aérea', async () => { await page.keyboard.press('Digit4'); await wait(secs * 1000); }));
  await page.keyboard.press('KeyV');
  await wait(1800);
  await page.keyboard.press('Digit2');
  await wait(500);
  const position = await page.evaluate((view) => window.benchWalk(view), walkView(SHOTS['catedral-oeste']));
  console.log(JSON.stringify({ position }));
  await wait(1500);
  out.push(await measure('a pie, Catedral oeste', () => wait(secs * 1000)));
  console.log(JSON.stringify({ label, renderer, carga_s: loadS, gpu, hc, errores: errors }));
} finally {
  await browser?.close();
  server.httpServer.close();
}
