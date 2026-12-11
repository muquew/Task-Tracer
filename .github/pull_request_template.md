## Problem and result

Describe the user-visible problem and the resulting behavior. Link the relevant issue when available.

## Validation

List the checks run and their results. Synthetic task data only.

- `npm run check` — typecheck + lint + unit tests + 5.3.0 round-trip proof + script probes
- `npm run build` — production build
- `npm run test:e2e` / `npm run test:a11y` — behavior suite (Chromium/Firefox/WebKit/mobile) / axe audit (zh light+dark: Today/Focus/Library/Settings/Editor/Palette; en: Today/Editor/Palette light, Library/Settings dark; zh mobile Today light+dark; serious/critical gate), when UI behavior changes
- Manual walkthrough in zh + en, keyboard, and a narrow viewport, when the UI changes

## Compatibility and remaining risks

Describe effects on stored tasks, imports, recurrence, offline use, or upgrades when relevant; otherwise write "No data-format change." The data-compatibility red lines are in [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/data-format.md](../docs/data-format.md).

- [ ] New UI strings exist in both `zh` and `en` (`src/i18n/ui.ts`)
- [ ] No hard-coded colors — design tokens from `src/styles/tokens.css` only
- [ ] Screenshots regenerated if a captured screen visibly changed: `docs/assets/` (hero via `build:hero`, sections via `frame:screenshots`), `public/screenshots/` install screenshots via `build:screenshots` (also refreshes the OG/Twitter image), and `docs/assets/social-preview.png` via `build:social` if logo/name/tagline changed
- [ ] Shortcut changes made only in the registry (`src/shortcuts.ts`) so bindings, Help table, and hints stay in step
- [ ] Version, `package.json`, and docs/changelog.md kept aligned if this is a release change
