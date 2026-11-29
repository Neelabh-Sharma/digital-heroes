import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests.
 *  - Local (default): starts the API on an in-memory, auto-seeded MongoDB with local storage
 *    and the Vite dev server, then drives the real UI.
 *  - Deployed: E2E_BASE_URL=https://<vercel-app> npx playwright test   (no local servers started)
 */
const remote = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: remote ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: remote ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: remote
    ? undefined
    : [
        {
          command: 'npm run dev:memory',
          cwd: '../server',
          url: 'http://localhost:4000/api/v1/health',
          timeout: 180_000,
          reuseExistingServer: true,
          env: {
            STORAGE_DRIVER: 'local',
            STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? 'whsec_e2e_local_secret',
            ...(process.env.STRIPE_SECRET_KEY ? { STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY } : {}),
          },
        },
        { command: 'npm run dev', url: 'http://localhost:5173', timeout: 120_000, reuseExistingServer: true },
      ],
});
