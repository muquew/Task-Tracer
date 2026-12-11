import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

/**
 * Layer boundaries (.github/CONTRIBUTING.md 架构与分层）, enforced cheaply:
 * - domain/ is pure: no React, no store/views/components/i18n/pwa,
 *   and nothing from data/ (shared record types live in
 *   domain/types.ts; the dependency runs data/ -> domain/ only).
 * - data/ owns persistence: no React, no store/views/components.
 * - views/ + components/ never touch persistence directly: value
 *   imports from data/repository|backup|normalize|saved-views are
 *   banned (type-only imports stay legal); go through the store.
 */
const boundary = (patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
});

export default tseslint.config(
  { ignores: ['dist', 'e2e/dist', 'legacy-src', 'tests', 'node_modules', 'test-results', 'playwright-report', 'public', 'coverage', 'release'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Build/release scripts are linted too (they ship the ZIP and
    // gate releases); Node globals only — the `globals` package is
    // not a direct dependency, so list what scripts/ actually uses.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { Buffer: 'readonly', console: 'readonly', process: 'readonly' },
    },
  },
  {
    // Type-checked rules for the app sources. Nine rules from
    // recommendedTypeChecked are off: enabling them today reports
    // 70 errors, all in src/ (mostly no-base-to-string /
    // no-unsafe-* around JSON parsing in data/), and fixing those
    // is app-code work, not lint wiring. The rest of the
    // type-checked set (no-floating-promises, await-thenable,
    // restrict-plus-operands, …) is enforced. Re-enable the nine
    // as src/ is cleaned up, one rule at a time.
    files: ['src/**/*.{ts,tsx}', 'vite.config.ts'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/no-misused-promises': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/prefer-promise-reject-errors': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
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
        message: 'domain/ must not depend on data/; shared record types live in domain/types.ts.',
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
