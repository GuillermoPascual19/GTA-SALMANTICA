import { defineConfig } from '@playwright/test';

// Smoke test de render: sirve dist/ con `vite preview` y abre la ciudad en Chrome.
// Necesita `npm run build` antes y un public/city/city.json (real o de prueba).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  // Uno a uno: el WebGL por software ocupa todos los núcleos y en paralelo la carga de la ciudad real no llega a tiempo.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    // Chrome del sistema (ya viene en los runners de GitHub): no se descarga nada.
    channel: 'chrome',
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
    launchOptions: {
      // WebGL por software en máquinas sin GPU.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
