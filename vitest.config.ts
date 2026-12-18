import { defineConfig } from 'vitest/config';

// Dos proyectos para que cada workflow ejecute solo lo suyo:
//   web  → lógica del juego (src/), sin navegador
//   data → pipeline de datos de OpenStreetMap (scripts/)
//   tools → herramientas del CI (.github/scripts/)
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'web', include: ['tests/unit/web/**/*.test.ts'], environment: 'node' } },
      { test: { name: 'data', include: ['tests/unit/data/**/*.test.ts'], environment: 'node' } },
      { test: { name: 'tools', include: ['tests/unit/tools/**/*.test.ts'], environment: 'node' } },
    ],
    coverage: { provider: 'v8', include: ['src/**', 'scripts/**'], reporter: ['text-summary', 'html'] },
  },
});
