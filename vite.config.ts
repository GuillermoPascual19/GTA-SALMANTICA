import { defineConfig } from 'vite';
import { fichasPlugin } from './scripts/fichas-taller.mjs';

// base relativa para que funcione en GitHub Pages (usuario.github.io/repo/)
export default defineConfig({
  base: './',
  plugins: [fichasPlugin()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
