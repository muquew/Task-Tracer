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
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (id.includes('@radix-ui')) return 'radix';
          if (/[\\/]node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) return 'motion';
          return 'vendor';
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
    },
  },
});
