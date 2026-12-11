import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

/**
 * Layer boundaries (docs/architecture.md), enforced cheaply:
 * - domain/ is pure: no React, no store/views/components/i18n/pwa,
 *   and from data/ only the shared record types.
 * - data/ owns persistence: no React, no store/views/components.
 * - views/ + components/ never touch persistence directly: value
 *   imports from data/repository|backup|normalize|saved-views are
 *   banned (type-only imports stay legal); go through the store.
 */
const boundary = (patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
});

export default tseslint.config(
  { ignores: ['dist', 'e2e/dist', 'legacy-src', 'scripts', 'tests', 'node_modules', 'test-results', 'playwright-report', 'public'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Production code only: tests may cross layers to build fixtures
    // (e.g. domain property tests minting canonical tasks via data/).
    files: ['src/domain/**/*.ts'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: boundary([
      {
        group: ['react', 'react-dom', 'zustand', 'motion', 'motion/*', '@radix-ui/*'],
        message: 'domain/ is pure logic: no UI/runtime dependencies.',
      },
      {
        group: ['../store/*', '../views/*', '../components/*', '../i18n/*', '../pwa/*'],
        message: 'domain/ must not depend on store/UI layers; pass values in.',
      },
      {
        group: ['../data/*'],
        allowTypeImports: true,
        message: 'domain/ may only take record types from data/, never persistence code.',
      },
    ]),
  },
  {
    files: ['src/data/**/*.ts'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: boundary([
      {
        group: ['react', 'react-dom', 'zustand', 'motion', 'motion/*', '@radix-ui/*'],
        message: 'data/ is the persistence layer: no React/UI dependencies.',
      },
      {
        group: ['../store/*', '../views/*', '../components/*', '../pwa/*'],
        message: 'data/ must not depend on store/UI layers.',
      },
    ]),
  },
  {
    files: ['src/views/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: boundary([
      {
        group: [
          '../data/repository',
          '../data/backup',
          '../data/normalize',
          '../data/saved-views',
          '../../data/repository',
          '../../data/backup',
          '../../data/normalize',
          '../../data/saved-views',
        ],
        allowTypeImports: true,
        message: 'UI never touches IndexedDB/persistence directly; use store actions.',
      },
    ]),
  },
);
