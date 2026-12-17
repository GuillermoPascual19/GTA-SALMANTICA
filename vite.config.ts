import { defineConfig } from 'vite';

// base relativa para que funcione en GitHub Pages (usuario.github.io/repo/)
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
