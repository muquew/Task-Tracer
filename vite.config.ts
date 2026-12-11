import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

export default defineConfig({
  plugins: [react()],
  // Relative base: the same dist/ works at a domain root, under a
  // subpath, and extracted from the portable ZIP (legacy behavior).
  // App routes are state, not URL paths, so relative assets are safe.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version.replace(/-.*$/, '')),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        // Only react/radix get named chunks. A catch-all 'vendor' or
        // 'motion' chunk defeats LazyMotion: domMax (drag/layout
        // features, ~28kB gzip) is meant to load async via
        // src/motion-features.ts, but forcing every motion module
        // into one statically-imported chunk made Vite modulepreload
        // it on first screen (194kB gzip first-screen JS). Letting
        // Rollup split the rest keeps the feature chunk async
        // (~166kB first-screen JS; layout chunk loads after mount).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (id.includes('@radix-ui')) return 'radix';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      // Logic layers only: views/components are covered by E2E journeys,
      // not by unit-coverage theater.
      include: ['src/domain/**/*.ts', 'src/data/**/*.ts', 'src/store/**/*.ts'],
      exclude: ['**/*.test.{ts,tsx}', 'src/data/types.ts', 'src/store/task-types.ts'],
      reporter: ['text', 'json-summary'],
      // Ratchet at the level measured 2026-12-11 (86.7 lines /
      // 85.9 branches / 90.6 functions overall; selectors 100,
      // task-transfer 88.7). Floors sit just below measurement so
      // the gate catches regressions, not rounding. CI must run
      // `npm run test:coverage` for this to bite — wiring that into
      // .github/workflows/checks.yml is a separate change.
      thresholds: {
        lines: 86,
        statements: 86,
        branches: 85,
        functions: 90,
        'src/store/selectors.ts': { lines: 100, branches: 100, functions: 100 },
        'src/store/task-transfer.ts': { lines: 85, functions: 80 },
      },
    },
  },
});
