# Contributing

Development guide: [docs/development.md](docs/development.md). Architecture: [docs/architecture.md](docs/architecture.md). Data contract: [docs/data-format.md](docs/data-format.md).

Task Tracer 6.0.0: React 19 + Vite + TypeScript, local-first PWA, no backend. Requires Node.js 22+.

```bash
npm ci
npm run dev
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Typecheck + Vite build + service-worker generation → `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Vitest unit tests (`src/**/*.test.ts`, node env, fake-indexeddb) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run typecheck` | `tsc -b --noEmit` + e2e config |
| `npm run lint` | ESLint over the repo |
| `npm run test:roundtrip` | 5.3.0 fixtures import → store → export, zero field differences |
| `npm run check` | typecheck + lint + unit tests + round-trip proof |
| `npm run test:a11y` | axe-core audit, serious/critical gate (needs Chromium, like e2e) |
| `npm run test:e2e` | Playwright behavior suite (Chromium; `npx playwright install chromium` first) |
| `npm run build:release` | Production build + portable ZIP with SHA-256 |

Before handing work over: `npm run typecheck && npm run lint && npm test && npm run build` all green, plus a manual walkthrough (below). A green test run does not replace looking at the UI.

## Source ownership

See [docs/architecture.md](docs/architecture.md) for the full module map. In short:

- `src/domain/` — pure logic (capture/search grammar, dates, recurrence, reminders, library models). No DOM, no storage, no globals; current time and known names are explicit parameters. New input/date rules go here, with unit tests.
- `src/data/` — IndexedDB repository, backup 2.4 codec, normalization, saved views. No React. This is the compatibility surface (red lines below).
- `src/store/` — Zustand stores and action orchestration. `store/tasks.ts` is the only layer that talks to both the repository and the UI.
- `src/views/`, `src/components/` — render store snapshots, call store actions. Never touch IndexedDB directly, never receive the whole app state as a prop.
- `src/i18n/ui.ts` — the zh + en string table (single source; `en` is typed against `zh`). No hardcoded UI strings in components.
- `src/styles/tokens.css` — all design tokens. Component CSS Modules reference tokens only; no hard-coded colors.
- `public/` — manifest, icons, fonts, historical download ZIPs. Published download bytes and checksums are never overwritten.

## Data-compatibility red lines

6.0.0 shares its database and backup format with 5.3.0. Breaking either destroys user data on upgrade. Do not, without an explicit migration plan approved by Jason:

- Rename or re-version `TaskTrackerDB` (v2), its stores (`tasks`, `config`), keyPaths, or config keys.
- Drop, rename, or change the meaning of any Task field in `src/data/types.ts`. Unknown fields in stored/imported records must round-trip untouched.
- Change the backup format from 2.4, its checksum, or what it includes/excludes (saved views and preferences stay out of the task backup; CSV stays report-only).
- Weaken the write contract: one transaction over both stores, `expectedRevision` gate, revision +1 per committed write, zero writes on conflict or invalid input, recovery checkpoint rules (≤10 points, ≥5 min interval, forced before destructive ops).
- Change date semantics: local due date/time + stored time zone, DST gap/overlap handling, recurrence advancing from the previous saved local date/time.

The 5.3.0 backup fixtures must keep importing with zero-difference round-trip. Use disposable browser profiles and synthetic data for import/recovery testing; never commit a real personal backup as a fixture.

## i18n rule

Every user-visible string exists in both the `zh` and `en` tables in `src/i18n/ui.ts` in the same change — including aria labels, placeholders, toasts, backup-file version notes, and default names for imported tasks. Switching language must re-render fully and must never rewrite task/project/tag text. Review changed flows in both languages.

## Accessibility

- Interactive elements are real buttons/inputs or Radix primitives (Dialog/DropdownMenu/Popover) — do not hand-roll focus traps, menus, or popovers.
- Focus must always be visible; dialogs return focus to their trigger; list rows are keyboard-navigable (`j`/`k`/arrows, Enter edits, Space completes) without hijacking inputs or menus.
- One toast live region; the action button sits outside it.
- Respect `prefers-reduced-motion` (MotionConfig + CSS) and forced-colors.
- Check narrow viewports (mobile bottom bar, editor sheet) and 44px touch targets for row actions.
- `npm run test:a11y` gates serious/critical axe violations across Today/Library/Settings/Editor/Palette (zh light+dark, en sample, mobile Today); it runs in CI and does not replace the walkthrough above.
- Copy discipline: no business-rule platitudes in the UI. Rules are expressed through control constraints, field validation, confirmations, and failure feedback — not standing explanatory text. See AGENTS.md.

## Design baseline

Visual baseline is the approved v3 mockup: Apple direction, warm paper background, ink/gray text, single pine-green accent, glass materials, fine grain. Tokens live in `src/styles/tokens.css`; dark theme overrides the same variables. Screenshots in `docs/assets/` are the reference for Today / Library / palette / editor / mobile in light and dark. UI changes that drift from this baseline need Jason's sign-off, not just a passing build. Regenerate screenshots when a change visibly alters a captured screen.

## Release flow

1. Work on a local branch / local commits. Commit each finished block locally (Conventional Commits).
2. **Never push or merge `main` without Jason's approval.** Vercel auto-deploys `main` to https://todo.muquew.com/ — merging is releasing.
3. After Jason approves the merge: confirm the Vercel deployment succeeded, open the production site, verify the new version loads, existing local data is intact, and quick capture / backup export still work.
4. Portable ZIP releases ship with a SHA-256 file; never overwrite already-published download bytes or checksums. Keep app version, `package.json` version, and CHANGELOG entry aligned.
5. Do not rewrite published git history. No credentials, private sessions, or personal data in the repo, tests, or site output.

## Commit style

Conventional Commits, one finished capability block per commit (`feat(today): …`, `fix(data): …`, `docs(readme): …`). Keep unrelated changes in separate commits. Local commits need no approval; **pushing or merging `main` always needs Jason's approval** (merge = deploy).

## Design principles

- Visual baseline v3: Apple direction, warm paper, ink/gray text, single pine-green accent, glass materials, fine grain. Drift from the baseline needs Jason's sign-off.
- Copy discipline: the UI shows only what helps the current task. No business-rule platitudes as standing text — rules live in control constraints, field validation, confirmations, and failure feedback.
- Information architecture is settled: Today (plan + brief) / Library (list + calendar) / project pages / command palette / settings. Do not restore the removed Projects overview, standalone Review, or Timeline screens.
- Local-first is the product: no accounts, no server calls with user data, no analytics, no third-party requests. A feature that needs a backend needs a different product.

## License of contributions

Task Tracer is personal non-commercial software (see [LICENSE](LICENSE)); commercial use requires muquew's prior written permission. By submitting a contribution you agree it may be distributed under the same license terms as the project.
