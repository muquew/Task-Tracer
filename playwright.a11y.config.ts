import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Axe audit run (npm run test:a11y): same production-build preview
 * server as the behavior suite, but only e2e/a11y.spec.ts. The base
 * config ignores that spec so `npm run test:e2e` stays behavior-only.
 */
export default defineConfig({
  ...base,
  testMatch: '**/a11y.spec.ts',
  testIgnore: undefined,
});
