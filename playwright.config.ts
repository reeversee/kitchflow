import { defineConfig, devices } from '@playwright/test'

/**
 * E2E against the production build (`vite preview`). The Supabase API is mocked per test
 * (e2e/support/mock-api.ts) so UI flows run in CI without a cloud project. Flows that need
 * the real database are covered by the PGlite SQL tests and by the manual checklist in docs/TESTING.md.
 */
/** Specs that also run on WebKit and Firefox. */
const COMPAT_SPECS = /(auth|inventory|operations|food-safety|offline|compat).spec.ts$/

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    locale: 'es-ES',
    timezoneId: 'Atlantic/Canary',
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 14'], browserName: 'chromium' } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    // Real engines (not Chromium with another user agent): Safari's WebKit as on iPhone, and
    // Firefox. A core subset, opt-in with COMPAT=1 (npm run test:compat; own CI job).
    // Playwright can only mock requests that pass through a service worker in Chromium, so
    // these engines run without it (tests that need it are skipped there).
    ...(process.env.COMPAT
      ? [
          {
            name: 'webkit',
            use: { ...devices['iPhone 14'], serviceWorkers: 'block' as const },
            testMatch: COMPAT_SPECS,
          },
          {
            name: 'firefox',
            use: {
              ...devices['Desktop Firefox'],
              viewport: { width: 1280, height: 800 },
              serviceWorkers: 'block' as const,
            },
            testMatch: COMPAT_SPECS,
          },
        ]
      : []),
  ],
  webServer: {
    command: 'npm run build:e2e && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
