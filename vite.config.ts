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
      exclude: ['**/*.test.{ts,tsx}', 'src/domain/types.ts', 'src/store/task-types.ts'],
      reporter: ['text', 'json-summary'],
      // Ratchet just below measured level. Re-baselined 2026-12-12 for
      // vitest 5: same 404 tests, but its v8 coverage counting moved
      // the numbers (87.5 lines / 86.1 statements / 81.8 branches /
      // 84.8 functions; selectors 100, task-transfer 81.7 lines) —
      // a measurement change, not lost tests. Enforced by
      // `npm run test:coverage` in checks.yml.
      thresholds: {
        lines: 87,
        statements: 86,
        branches: 81,
        functions: 84,
        'src/store/selectors.ts': { lines: 100, branches: 100, functions: 100 },
        'src/store/task-transfer.ts': { lines: 81, functions: 80 },
      },
    },
  },
});
