import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';

/**
 * Layer boundaries (.github/CONTRIBUTING.md 架构与分层）, enforced cheaply:
 * - domain/ is pure: no React, no store/views/components/i18n/pwa,
 *   and nothing from data/ (shared record types live in
 *   domain/types.ts; the dependency runs data/ -> domain/ only).
 * - data/ owns persistence: no React, no store/views/components/pwa.
 * - store/ orchestrates: no React/DOM UI, no views/components/pwa;
 *   it is the only layer that wires data/ + domain/ to the UI.
 * - pwa/ may read store state and i18n, but never views/components
 *   and never data/ values (type-only imports stay legal).
 * - views/ + components/ never touch persistence directly: value
 *   imports from anywhere in data/ are banned (type-only imports
 *   stay legal); go through the store.
 * - localStorage/sessionStorage: only src/local-storage.ts may touch
 *   them directly. Everyone else uses readLocal/writeLocal/
 *   removeLocal from there (store/theme preferences, the editor
 *   draft in components/Editor, the cross-tab ping in App, the
 *   unsaved-work check in pwa/register). Tests are exempt so they
 *   can seed/inspect storage.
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
    // Static JSX accessibility checks (recommended set). The axe
    // E2E suite (e2e/a11y.spec.ts, npm run test:a11y) stays the
    // runtime gate; this catches what axe cannot see in unrendered
    // branches. Deliberate patterns (combobox activedescendant,
    // roving-tabindex containers, autofocus in user-invoked
    // dialogs/inline edits) carry per-line disables with reasons.
    files: ['src/**/*.tsx'],
    ...jsxA11y.flatConfigs.recommended,
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // react-hooks 7's recommended set adds the React Compiler rules.
      // This app does not use the compiler, and the four rules report
      // 20 errors on established patterns (ref tokens mutated in
      // handlers, storage refresh kicked off from effects). They stay
      // off until/unless the compiler is adopted; rules-of-hooks and
      // exhaustive-deps remain enforced via recommended above.
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/immutability': 'off',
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
        group: ['../store/*', '../views/*', '../components/*', '../i18n/*', '../pwa/*', '../local-storage'],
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
        group: ['../store/*', '../views/*', '../components/*', '../pwa/*', '../local-storage'],
        message: 'data/ must not depend on store/UI layers.',
      },
    ]),
  },
  {
    files: ['src/views/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: boundary([
      {
        group: ['../data/*', '../../data/*'],
        allowTypeImports: true,
        message: 'UI never touches IndexedDB/persistence directly; use store actions.',
      },
    ]),
  },
  {
    files: ['src/store/**/*.ts'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: boundary([
      {
        group: ['react', 'react-dom', 'motion', 'motion/*', '@radix-ui/*'],
        message: 'store/ is state orchestration, not UI: no React/rendering dependencies.',
      },
      {
        group: ['../views/*', '../components/*', '../pwa/*'],
        message: 'store/ must not depend on UI or pwa layers; UI subscribes to the store.',
      },
    ]),
  },
  {
    files: ['src/pwa/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: boundary([
      {
        group: ['../views/*', '../components/*'],
        message: 'pwa/ must not depend on views/components; it renders only its own prompt.',
      },
      {
        group: ['../data/*'],
        allowTypeImports: true,
        message: 'pwa/ never touches persistence directly; read store state instead.',
      },
    ]),
  },
  {
    // Direct Web Storage access is confined to src/local-storage.ts
    // (see header). window./globalThis. spellings are banned too so
    // the global ban cannot be sidestepped.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/local-storage.ts', 'src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'localStorage',
          message: 'Use readLocal/writeLocal/removeLocal from src/local-storage.ts.',
        },
        {
          name: 'sessionStorage',
          message: 'Use readLocal/writeLocal/removeLocal from src/local-storage.ts.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'window',
          property: 'localStorage',
          message: 'Use readLocal/writeLocal/removeLocal from src/local-storage.ts.',
        },
        {
          object: 'window',
          property: 'sessionStorage',
          message: 'Use readLocal/writeLocal/removeLocal from src/local-storage.ts.',
        },
        {
          object: 'globalThis',
          property: 'localStorage',
          message: 'Use readLocal/writeLocal/removeLocal from src/local-storage.ts.',
        },
        {
          object: 'globalThis',
          property: 'sessionStorage',
          message: 'Use readLocal/writeLocal/removeLocal from src/local-storage.ts.',
        },
      ],
    },
  },
);
