import { defineConfig, devices } from '@playwright/test';

// End-to-end tests drive the browser build (the Rust core compiled to WebAssembly).
// Build first: `npm run build`, then `npx playwright test`.
//
// PK_E2E_PORT and PK_E2E_DIST run the same tests against another port and another build folder
// (for example `npx vite build --outDir <tmp>` while `dist` is in use), leaving 4173 alone.
const port = Number(process.env.PK_E2E_PORT) || 4173;
const dist = process.env.PK_E2E_DIST;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    locale: 'it-IT',
    timezoneId: 'Europe/Rome',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx vite preview --port ${port} --strictPort${dist ? ` --outDir "${dist}"` : ''}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
