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

Hand over only with `npm run check` + `npm run build` green and a manual walkthrough (zh + en, keyboard, narrow viewport).

## Architecture

Static PWA, no server. Data in IndexedDB, byte-compatible with 5.3.0 (same database, same backup format).

Stack: React 19 + TypeScript, Vite 7, Zustand 5, Motion 12, Radix Dialog/DropdownMenu, CSS Modules over tokens (`src/styles/tokens.css`), native IndexedDB, Vitest + Playwright, Vercel static hosting. Geist self-hosted in `public/fonts/`; no third-party requests.

### Source ownership

Dependency direction: `views/components → store → data/domain`.

- `src/domain/` — pure logic (capture/search grammar, dates, recurrence, reminders, library models). No DOM, no storage, no globals; current time, known names, and time zone are explicit parameters. New input/date rules go here, with unit tests.
- `src/data/` — IndexedDB repository, backup 2.4 codec, normalization, saved views. No React. This is the compatibility surface (red lines below).
- `src/store/` — Zustand stores and action orchestration. `store/tasks.ts` is the only layer that talks to both the repository and the UI.
- `src/views/`, `src/components/` — render store snapshots, call store actions. Never touch IndexedDB directly, never receive the whole app state as a prop.
- `src/i18n/ui.ts` — the zh + en string table (single source; `en` is typed against `zh`). No hardcoded UI strings in components.
- `src/styles/tokens.css` — all design tokens. Component CSS Modules reference tokens only; no hard-coded colors.
- `public/` — manifest, icons, fonts, install screenshots, robots/sitemap, service-worker template. No release ZIPs: those are GitHub Release assets.

IA is settled: Today / Library / project pages / command palette / settings. Do not restore Projects overview, standalone Review, or Timeline.

### PWA, offline, reminders

`public/manifest.json`: standalone install, icons, screenshots, `?capture=1` shortcut, share target. SW source `public/sw.js`; `scripts/build-sw.mjs` writes precache manifest + version hash into `dist/sw.js` (atomic precache, shell fallback, `CLIENT_VERSION` handshake, `SKIP_WAITING` only after user confirmation, refused with unsaved draft). Prompts in `src/pwa/`. CSP in `vercel.json` (`script-src 'self'`; pre-paint theme script `public/theme-init.js`).

Reminders: engine (`src/domain/reminders.ts`) schedules while the app runs, dedupes via conditional write; due while fully closed = not guaranteed (first reminders: 30-minute missed window; snoozed always fire).

Self-hosting: dedicated HTTPS origin, keep `vercel.json` headers (or equivalents); SW/manifest/icons/fonts stay together; different origin/port = new workspace.

## Data-compatibility red lines

6.0.0 shares its database and backup format with 5.3.0. Breaking either destroys user data on upgrade. Do not, without an explicit migration plan approved by the maintainer:

- Rename or re-version `TaskTrackerDB` (v2), its stores (`tasks`, `config`), keyPaths, or config keys.
- Drop, rename, or change the meaning of any Task field in `src/data/types.ts`. Unknown fields in stored/imported records must round-trip untouched.
- Change the backup format from 2.4, its checksum, or what it includes/excludes (saved views and preferences stay out of the task backup; CSV stays report-only).
- Weaken the write contract: one transaction over both stores, `expectedRevision` gate, revision +1 per committed write, zero writes on conflict or invalid input, recovery checkpoint rules (≤10 points, ≥5 min interval, forced before destructive ops).
- Change date semantics: local due date/time + stored time zone, DST gap/overlap handling, recurrence advancing from the previous saved local date/time.

Fixtures in `src/data/fixtures/` (synthetic, from the legacy app) must round-trip zero-difference (`npm run test:roundtrip`, in `check` + CI). Never edit a fixture to pass; a diff = broken compatibility. Disposable profiles + synthetic data only; never commit a real backup.

## Testing

- **Unit (Vitest):** domain logic + data layer (codec round-trip, normalize, repository transactions/revision/recovery).
- **E2E (Playwright):** production build (`vite preview` :4179, `e2e/dist`), semantic locators, zh-CN / Asia/Tokyo pinned, fresh context per test.
- **A11y:** `npm run test:a11y` gates serious/critical axe violations (Today/Library/Settings/Editor/Palette, zh light+dark, en, mobile), in CI.
- CI (`.github/workflows/checks.yml`) runs typecheck, lint, unit tests, round-trip, build, e2e, and the axe audit on push/PR.

## i18n rule

Every user-visible string lands in both `zh` and `en` tables (`src/i18n/ui.ts`) in the same change, aria/placeholder/toast/backup notes included. Language switch re-renders fully, never rewrites task/project/tag text.

## Accessibility

- Interactive elements are real buttons/inputs or Radix primitives — do not hand-roll focus traps, menus, or popovers.
- Focus must always be visible; dialogs return focus to their trigger; list rows are keyboard-navigable (`j`/`k`/arrows, Enter edits, Space completes) without hijacking inputs or menus.
- One toast live region; the action button sits outside it.
- Respect `prefers-reduced-motion` (MotionConfig + CSS) and forced-colors.
- Check narrow viewports (mobile bottom bar, editor sheet) and 44px touch targets for row actions.
- Copy discipline: no business-rule platitudes in the UI. Rules are expressed through control constraints, field validation, confirmations, and failure feedback — not standing explanatory text. See [docs/AGENTS.md](../docs/AGENTS.md).

## Design baseline

Design baseline: Apple direction, warm paper, ink/gray text, single pine-green accent (`--accent: #1f5c4d`, dark `#6fcea6`), glass, fine grain. Tokens in `src/styles/tokens.css`. `docs/assets/` screenshots are the reference; drift needs maintainer sign-off. Regenerate affected screenshots after visible changes (production build, en UI, synthetic data, 1440×900 / 390×844, WebP ~80, <100 KB, hero <500 KB).

Logo: `public/fav/task-tracer.svg` is the single source. Edit it, run `npm run build:icons` (regenerates favicon ICO/PNGs, apple-touch, android + maskable icons, `docs/assets/social-preview.png`), mirror the mark in `LogoIcon` (`src/components/icons.tsx`), and commit the generated files with the SVG.

No accounts, no server calls with user data, no analytics, no third-party requests.

## Security

No account/server/sync; data in IndexedDB, origin-scoped, never transmitted. Assets self-hosted, no third-party requests.

- **In scope:** XSS/HTML injection through task text, imported backups, `?add=` capture parameters, or share-target input; a crafted backup/saved-views file corrupting existing data on import; service-worker/cache poisoning; clickjacking; dependency vulnerabilities in the shipped bundle; anything exfiltrating local data.
- **Defenses:** strict CSP (`script-src 'self'`, no inline scripts — `vercel.json`), `frame-ancestors 'none'` and related headers, import preview with checksum verification before any write, transactional writes with optimistic-concurrency checks, recovery checkpoints before destructive operations, undo for import/restore/delete.
- **Out of scope:** an attacker with the unlocked device/browser profile; browser/OS vulnerabilities; data loss from clearing site data (mitigated by exported backups). The backup checksum (FNV-1a) is an integrity check, not a signature. Backups are plain JSON — anyone holding the file can read it.

Report privately via **Security → Report a vulnerability**; if unavailable, open an issue requesting a private channel without disclosing details. Include version, browser/OS, impact, minimal synthetic reproduction. Never publish personal backups/credentials/unredacted diagnostics.

## Release flow

1. Work in local commits, one finished capability block per commit (Conventional Commits). Local commits need no approval.
2. **Never push or merge `main` without maintainer approval.** Vercel auto-deploys `main` to https://todo.muquew.com/ — merging is releasing.
3. Keep app version, `package.json` version, and the docs/CHANGELOG.md entry (with release date) aligned.
4. After the maintainer approves the push, tag the release `v<version>` and push the tag: `.github/workflows/release.yml` runs checks, builds the portable ZIP + SHA-256, and creates the GitHub Release with notes from the docs/CHANGELOG.md section. ZIPs are Release assets only — never commit them, never overwrite a published asset.
5. Confirm the Vercel deployment succeeded, open the production site, verify the new version loads, existing local data is intact, and quick capture / backup export still work.
6. Do not rewrite published git history. No credentials, private sessions, or personal data in the repo, tests, or site output.

## License of contributions

Task Tracer is personal non-commercial software (see [LICENSE](../LICENSE)); commercial use requires muquew's prior written permission. By submitting a contribution you agree it may be distributed under the same license terms as the project. Third-party notices (Tabler Icons MIT, Geist OFL, bundled libraries) are in [docs/THIRD_PARTY_NOTICES.md](../docs/THIRD_PARTY_NOTICES.md) and ship in the portable ZIP.
