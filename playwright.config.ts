import { defineConfig, devices } from '@playwright/test';

/**
 * E2E behavior suite (M6). Runs against the production build served by
 * `vite preview`, i.e. exactly what ships — no dev-only seed button, so
 * every test creates its own data through the UI (fresh browser context
 * per test = fresh IndexedDB/localStorage).
 *
 * Locale/timezone are pinned: the app derives its default language from
 * `navigator.language` (zh-CN here) and "today" from the local clock
 * (Asia/Tokyo), so date-grammar assertions are deterministic.
 */
const PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  // The axe audit has its own config/script (playwright.a11y.config.ts,
  // npm run test:a11y) so the behavior suite stays fast.
  testIgnore: '**/a11y.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // No retries locally (a flake must be seen); one retry in CI only.
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: BASE_URL,
    locale: 'zh-CN',
    timezoneId: 'Asia/Tokyo',
    colorScheme: 'light',
    // The app honors prefers-reduced-motion; this keeps row/toast
    // animations from racing assertions.
    reducedMotion: 'reduce',
    // The first-run intro is covered by its own spec; every other
    // test starts as a returning user.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: BASE_URL,
          localStorage: [{ name: 'onboarding-done', value: '1' }],
        },
      ],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'firefox',
      timeout: 60_000,
      use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'webkit',
      // Headless WebKit renders the glass/backdrop-blur surfaces very
      // slowly on small CI CPUs; actionability (stable-frame) checks
      // need the longer budget. Behavior assertions are unchanged.
      timeout: 90_000,
      expect: { timeout: 15_000 },
      use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Mobile viewport on Chromium: bottom bar + capture geometry.
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: {
    // Build into e2e/dist (gitignored via the `dist/` rule) instead of
    // the shared dist/, so a concurrent `npm run build` cannot swap
    // hashed assets under the preview server mid-run.
    command:
      `npx tsc -b && npx vite build --outDir e2e/dist && node scripts/build-sw.mjs --dist e2e/dist && ` +
      `npx vite preview --outDir e2e/dist --port ${PORT} --strictPort --host 127.0.0.1`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
