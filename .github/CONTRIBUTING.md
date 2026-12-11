# Contributing

Task Tracer 6.0.0: React 19 + Vite + TypeScript, local-first PWA, no backend. Requires Node.js 22+.

```bash
npm ci
npm run dev
```

User guide: [docs/guide.md](../docs/guide.md) · Data contract: [docs/data-format.md](../docs/data-format.md)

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
| `npm run test:e2e` | Playwright behavior suite, Chromium/Firefox/WebKit/mobile (`npx playwright install chromium firefox webkit` first) |
| `npm run test:a11y` | axe-core audit, serious/critical gate (Chromium) |
| `npm run build:release` | Production build + portable ZIP with SHA-256 → `release/` (gitignored; ships as a GitHub Release asset, never committed) |

Before handing work over: `npm run check` and `npm run build` green, plus a manual walkthrough (zh + en, keyboard, narrow viewport). A green test run does not replace looking at the UI.

## Architecture

Static PWA: the build output is plain files, there is no server. Data lives in IndexedDB and is byte-compatible with 5.3.0 (same database, same backup format) — the rewrite changed the UI and code structure, not the data.

```mermaid
flowchart LR
    subgraph UI["Views & components"]
        Today[Today] --- Library[Library / Calendar] --- Project[Project pages]
        Palette[Command palette] --- Editor[Editor] --- Settings[Settings]
    end
    UI --> Store["Zustand stores<br/>tasks · ui · theme · toast"]
    Store --> Domain["domain/<br/>capture & search grammar · dates · recurrence · reminders"]
    Store --> Data["data/<br/>IndexedDB repository · backup 2.4 · saved views"]
    Data --> IDB[("IndexedDB<br/>TaskTrackerDB v2")]
    SW["Service worker<br/>precache · offline shell · update prompt"] -.-> UI
```

Stack: React 19 + TypeScript, Vite 7, Zustand 5, Motion 12 (`reducedMotion="user"`), Radix Dialog/DropdownMenu for focus/aria, CSS Modules over design tokens (`src/styles/tokens.css`, no CSS framework), native IndexedDB, Vitest + Playwright, Vercel static hosting. Runtime dependencies are only react / react-dom / zustand / motion / Radix. Geist is self-hosted in `public/fonts/`; the app makes no third-party requests.

### Source ownership

Dependency direction: `views/components → store → data/domain`.

- `src/domain/` — pure logic (capture/search grammar, dates, recurrence, reminders, library models). No DOM, no storage, no globals; current time, known names, and time zone are explicit parameters. New input/date rules go here, with unit tests.
- `src/data/` — IndexedDB repository, backup 2.4 codec, normalization, saved views. No React. This is the compatibility surface (red lines below).
- `src/store/` — Zustand stores and action orchestration. `store/tasks.ts` is the only layer that talks to both the repository and the UI.
- `src/views/`, `src/components/` — render store snapshots, call store actions. Never touch IndexedDB directly, never receive the whole app state as a prop.
- `src/i18n/ui.ts` — the zh + en string table (single source; `en` is typed against `zh`). No hardcoded UI strings in components.
- `src/styles/tokens.css` — all design tokens. Component CSS Modules reference tokens only; no hard-coded colors.
- `public/` — manifest, icons, fonts, install screenshots, robots/sitemap, service-worker template. No release ZIPs: those are GitHub Release assets.

Information architecture is settled: Today (plan + brief) / Library (list + calendar) / project pages / command palette / settings. Do not restore the removed Projects overview, standalone Review, or Timeline screens.

### PWA, offline, reminders

`public/manifest.json` declares standalone install, icons, screenshots, the `?capture=1` shortcut, and the share target. The service worker source is `public/sw.js`; `scripts/build-sw.mjs` scans `dist/` at build time and writes the precache manifest + version hash into `dist/sw.js`: atomic precache, navigation fallback to the shell, `CLIENT_VERSION` handshake, `SKIP_WAITING` only after user confirmation (refused while a draft/capture is unsaved), `notificationclick` focuses a window and posts `task-tracer:notification-click`. Registration and update/install prompts live in `src/pwa/`. CSP is in `vercel.json` (`script-src 'self'`, no inline scripts; the pre-paint theme script is `public/theme-init.js`).

Honest reminder limit: a local-only app has no reliable background alarm. The engine (`src/domain/reminders.ts`) schedules while the app runs and dedupes through a conditional repository write before delivery; reminders due while the app is fully closed are not guaranteed (first reminders have a 30-minute missed window; snoozed ones always fire).

Self-hosting: serve the production build from a dedicated HTTPS origin and keep the security headers in `vercel.json` (or equivalents). Service worker, manifest, icons, and fonts must stay together; a different origin or port is a new workspace (move data via JSON backup).

## Data-compatibility red lines

6.0.0 shares its database and backup format with 5.3.0. Breaking either destroys user data on upgrade. Do not, without an explicit migration plan approved by Jason:

- Rename or re-version `TaskTrackerDB` (v2), its stores (`tasks`, `config`), keyPaths, or config keys.
- Drop, rename, or change the meaning of any Task field in `src/data/types.ts`. Unknown fields in stored/imported records must round-trip untouched.
- Change the backup format from 2.4, its checksum, or what it includes/excludes (saved views and preferences stay out of the task backup; CSV stays report-only).
- Weaken the write contract: one transaction over both stores, `expectedRevision` gate, revision +1 per committed write, zero writes on conflict or invalid input, recovery checkpoint rules (≤10 points, ≥5 min interval, forced before destructive ops).
- Change date semantics: local due date/time + stored time zone, DST gap/overlap handling, recurrence advancing from the previous saved local date/time.

The synthetic 5.3.0 fixtures in `src/data/fixtures/` (rich 15-task, plain 8-task, saved views; generated from the legacy app, no real user data) must keep importing with zero-difference round-trip — `npm run test:roundtrip`, part of `check` and CI. Never edit a fixture to make a failing round-trip pass; a diff means the data layer broke compatibility. Use disposable browser profiles and synthetic data for import/recovery testing; never commit a real personal backup. In dev, the empty Today page offers a one-click synthetic-data import from the same fixtures.

## Testing

- **Unit (Vitest):** domain pure logic (grammar, dates/DST, recurrence, reminders, filtering, backup freshness) and the data layer (backup codec round-trip, normalize, repository transactions/revision/recovery points).
- **Behavior e2e (Playwright):** `e2e/` runs the production build (`vite preview` on port 4179, built into `e2e/dist`) with semantic locators (role/label/placeholder), zh-CN / Asia/Tokyo pinned, fresh browser context per test. Covers capture grammar, complete/repeat/undo, today planning, search/batch, editor draft recovery, fixture import/export round-trip, saved views, theme/language, offline persistence. `npx playwright show-report` after a failure.
- **Accessibility:** `npm run test:a11y` gates serious/critical axe violations across Today/Library/Settings/Editor/Palette (zh light+dark, en sample, mobile); it runs in CI and does not replace the walkthrough.
- CI (`.github/workflows/checks.yml`) runs typecheck, lint, unit tests, round-trip, build, e2e, and the axe audit on push/PR.

## i18n rule

Every user-visible string exists in both the `zh` and `en` tables in `src/i18n/ui.ts` in the same change — including aria labels, placeholders, toasts, backup-file version notes, and default names for imported tasks. Switching language must re-render fully and must never rewrite task/project/tag text. Review changed flows in both languages.

## Accessibility

- Interactive elements are real buttons/inputs or Radix primitives — do not hand-roll focus traps, menus, or popovers.
- Focus must always be visible; dialogs return focus to their trigger; list rows are keyboard-navigable (`j`/`k`/arrows, Enter edits, Space completes) without hijacking inputs or menus.
- One toast live region; the action button sits outside it.
- Respect `prefers-reduced-motion` (MotionConfig + CSS) and forced-colors.
- Check narrow viewports (mobile bottom bar, editor sheet) and 44px touch targets for row actions.
- Copy discipline: no business-rule platitudes in the UI. Rules are expressed through control constraints, field validation, confirmations, and failure feedback — not standing explanatory text. See [docs/AGENTS.md](../docs/AGENTS.md).

## Design baseline

Visual baseline is the approved v3 mockup: Apple direction, warm paper background, ink/gray text, single pine-green accent (`--accent: #1f5c4d`, dark `#6fcea6`), glass materials, fine grain. Tokens live in `src/styles/tokens.css`; dark theme overrides the same variables. Screenshots in `docs/assets/` are the reference for Today / Library / Calendar / Editor / Palette / Focus / Settings / mobile in light and dark. UI changes that drift from this baseline need Jason's sign-off, not just a passing build. Regenerate the affected screenshot after a visible change: production build, English UI, synthetic data, desktop 1440×900 / mobile 390×844, WebP quality ~80, single image <100 KB (hero <500 KB).

Local-first is the product: no accounts, no server calls with user data, no analytics, no third-party requests. A feature that needs a backend needs a different product.

## Security

Threat model: no account, no server, no sync — task data lives in IndexedDB in the user's browser profile, scoped to the app origin, never transmitted. Fonts and assets are self-hosted; the app makes no third-party requests.

- **In scope:** XSS/HTML injection through task text, imported backups, `?add=` capture parameters, or share-target input; a crafted backup/saved-views file corrupting existing data on import; service-worker/cache poisoning; clickjacking; dependency vulnerabilities in the shipped bundle; anything exfiltrating local data.
- **Defenses:** strict CSP (`script-src 'self'`, no inline scripts — `vercel.json`), `frame-ancestors 'none'` and related headers, import preview with checksum verification before any write, transactional writes with optimistic-concurrency checks, recovery checkpoints before destructive operations, undo for import/restore/delete.
- **Out of scope:** an attacker with the unlocked device/browser profile; browser/OS vulnerabilities; data loss from clearing site data (mitigated by exported backups). The backup checksum (FNV-1a) is an integrity check, not a signature. Backups are plain JSON — anyone holding the file can read it.

Report vulnerabilities privately via the repository's **Security → Report a vulnerability** when available; otherwise open an issue requesting a private channel **without** disclosing the vulnerability. Include affected version, browser/OS, impact, and a minimal reproduction with synthetic tasks. Never publish personal backups, saved views, drafts, credentials, or unredacted diagnostics. Ordinary bugs go to [Issues](https://github.com/muquew/Task-Tracer/issues/new/choose).

## Release flow

1. Work in local commits, one finished capability block per commit (Conventional Commits). Local commits need no approval.
2. **Never push or merge `main` without Jason's approval.** Vercel auto-deploys `main` to https://todo.muquew.com/ — merging is releasing.
3. Keep app version, `package.json` version, and the docs/CHANGELOG.md entry (with release date) aligned.
4. After Jason approves the push, tag the release `v<version>` and push the tag: `.github/workflows/release.yml` runs checks, builds the portable ZIP + SHA-256, and creates the GitHub Release with notes from the docs/CHANGELOG.md section. ZIPs are Release assets only — never commit them, never overwrite a published asset.
5. Confirm the Vercel deployment succeeded, open the production site, verify the new version loads, existing local data is intact, and quick capture / backup export still work.
6. Do not rewrite published git history. No credentials, private sessions, or personal data in the repo, tests, or site output.

## License of contributions

Task Tracer is personal non-commercial software (see [LICENSE](../LICENSE)); commercial use requires muquew's prior written permission. By submitting a contribution you agree it may be distributed under the same license terms as the project. Third-party notices (Tabler Icons MIT, Geist OFL, bundled libraries) are in [docs/THIRD_PARTY_NOTICES.md](../docs/THIRD_PARTY_NOTICES.md) and ship in the portable ZIP.
