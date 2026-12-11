## Problem and result

Describe the user-visible problem and the resulting behavior. Link the relevant issue when available.

## Validation

List the checks actually run and their results; explain checks not run. Use synthetic task data — do not attach personal exports or browser profiles.

- `npm run check` — typecheck + lint + unit tests + 5.3.0 round-trip proof
- `npm run build` — production build
- `npm run test:e2e` / `npm run test:a11y` — behavior suite (Chromium/Firefox/WebKit/mobile) / axe audit (Today/Library/Settings/Editor/Palette, zh+en, light+dark, mobile; serious/critical gate), when UI behavior changes
- Manual walkthrough in zh + en, keyboard, and a narrow viewport, when the UI changes (a green test run does not replace looking at the UI)

## Compatibility and remaining risks

Describe effects on stored tasks, imports, recurrence, offline use, or upgrades when relevant; otherwise write "No data-format change." The data-compatibility red lines are in [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/data-format.md](../docs/data-format.md).

- [ ] New UI strings exist in both `zh` and `en` (`src/i18n/ui.ts`)
- [ ] No hard-coded colors — design tokens from `src/styles/tokens.css` only
- [ ] Screenshots in `docs/assets/` regenerated if a captured screen visibly changed
- [ ] Version, `package.json`, and docs/changelog.md kept aligned if this is a release change
