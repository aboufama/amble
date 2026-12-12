import { defineConfig } from '@playwright/test';

// Set PW_CHROMIUM_PATH to use an existing Chromium binary instead of Playwright's download.
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
// Set PW_PORT to run the dev server for the tests on another port.
const port = Number(process.env.PW_PORT) || 5199;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    // The tests start in the editor with every block in the palette, inside the game (its blocks). (Home,
    // where a visit starts, the simple palette and the map have their own tests: e2e/start.spec.ts, e2e/map.spec.ts.)
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${port}`,
          localStorage: [
            { name: 'amble:start', value: 'editor' },
            { name: 'amble:palette', value: 'all' },
            { name: 'amble:view', value: 'inside' },
            { name: 'amble:blocks', value: 'on' },
          ],
        },
      ],
    },
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath,
      // Software WebGL so the 3D engine works on machines without a GPU (CI).
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 60_000,
    env: { OPENAI_API_KEY: '', AMBLE_E2E: '1' },
  },
});
