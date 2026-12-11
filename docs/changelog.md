# Changelog

All notable changes to Task Tracer are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/); versions match `package.json` and the portable ZIP names on the [releases page](https://github.com/muquew/Task-Tracer/releases).

## Unreleased

Today is the desk, the library is the warehouse. These changes are already
live on `main` (todo.muquew.com deploys from `main`), but the version is
deliberately held at 6.2.0 until the next release is cut — so the live app
may show 6.2.0 in Settings → Help & about while already containing
everything below. The portable ZIP for this section does not exist yet;
the latest ZIP remains 6.2.0.

### Added

- Three-step first-run intro (capture → pick for today → focus), skippable,
  shown once, and replayable from Settings → General or Help & about.
- Five accent colors — pine, amber, indigo, rose, slate — picked in
  Settings → General and applied in both color schemes.
- Three theme variants join light/dark/system: warm paper, night blue, and
  high contrast.
- Day-arc icon family with micro-animations: distinct Today / add-to-today /
  Focus / return-to-library marks derived from the logo arc (sun on the
  descending arc, plus entering, apex sun, sun set below the horizon),
  honoring `prefers-reduced-motion`.
- Review brief statistics: tomorrow's planned tasks, last-7-days completions
  as a bar strip, and a rhythm line (how many of the last 7 days had a
  completion), collapsed by default off Today's main flow.
- Project color palette: a project's library filter header can rename the
  project and pick one of 8 colors (or Auto, the hash color); the choice is
  device-local and follows renames.
- Calendar planned days: the library calendar marks planned days alongside
  due days; clicking a day filters to it and `+` creates that day's task.
- Command palette gains choose-for-today and start-focus commands.
- Full-desk hint when more than 8 tasks are planned for today.
- Help deep links: the info icon beside a block opens the matching Help
  chapter and highlights it; explanations live once in Help, pages stay clean.

### Changed

- Mobile capture lives in the thumb zone: the bottom `+` opens a capture
  sheet, library capture docks above the bottom bar, and add-to-today is
  always visible on touch. Toasts dock above open sheets instead of
  covering them; editor delete asks first.
- Keyboard: one Tab stop per task list with roving `j`/`k` navigation.
- Robustness sweep: repeat chains survive archived occurrences, imports
  are structurally capped, corrupt local config self-repairs, double
  submits can't duplicate, and large libraries stay responsive.

- Planning model: future-dated capture on Today goes to the library planned
  for that date; unfinished planned tasks return to the library on a new
  day; a recurring task's next occurrence is planned for its date. Example
  tasks seed one on the desk, the rest in the library.
- The sidebar and Today rail speak only about today (today count, completion
  ring, in-progress and overdue counts); tomorrow and this week live in the
  review brief. Next-up (Focus / postpone) sits in Today's main column.
- Editor converges on name / planned / due, with tags and the rest behind
  "More"; repeat offers daily / weekly pick-days / monthly (with last-day
  toggle) / custom, and pause/resume moved to the row menu.
- Library filter chips are status-only; project and tag filtering goes
  through search (`project:` / `tag:`) or the sidebar. A project is the
  library filtered to it — capture there lands in the project.
- Settings recategorized to four tabs — General (language, appearance,
  intro replay) / Reminders / Data (backup, cleanup, recovery points,
  diagnostics) / Help & about (help chapters, shortcut table, version,
  update check, install, example tasks).
- Reminders are quiet by default: sound and vibration are off until turned
  on, globally or per task, behind one ring switch. Tapping a reminder
  notification opens Focus; snoozing postpones the plan too.
- Backup freshness is age-only ("last backup X days ago"); import merge
  keeps both same-name tasks with no strategy picker.
- Keyboard shortcuts were unified into one registry (bindings, Help table,
  menu and tooltip hints all read it; `Mod` displays as ⌘ on Apple
  platforms, Ctrl elsewhere). Old → new:
  - Command palette: `Ctrl/Cmd+P` or `Cmd+K` → `Mod+K` (`Ctrl+K` no longer
    focuses library search, and `Mod+P` no longer hijacks print).
  - Library search: `Ctrl+K` → `/`.
  - Settings: `Ctrl+M` → `Mod+,`.
  - New task for today / capture details: `Ctrl+I` → `Mod+I` (⌘I works now).
  - New: `C` quick capture, `Mod+1` Today, `Mod+2` Library, `?` Help.
  - Task rows (while a row is focused): `J`/`K` move, `Enter` edit,
    `Space` complete/restore, `F` Focus, `T` add to / remove from Today.
  - Unchanged: `Mod+Z` undo, `Esc` close.
- Tagline centers on today: "Plan today. Let the rest wait." / 计划今天，其余放下。

### Removed

- Saved-views UI (sidebar, library, settings, palette, import/export
  entries). Saved-view data is kept for round-trip compatibility only; see
  [data-format.md](data-format.md).
- Sidebar legacy presets (overdue and similar warehouse counts), CSV
  export, and the standalone project page with its stats zone.
- Settings Experience and Cleanup pages (cleanup merged into Data), the
  reminder repeat-interval control (stored values and the 10-repeat /
  24-hour cap still apply), and the separate sound/vibration switches
  (merged into one ring switch).
- Sun / Target / Flag icons, replaced by the day-arc family above.

## 6.2.0 — 2026-12-11

A full-repository audit round: every finding fixed, no new features.

- Accessibility: Focus view now traps keyboard focus like a real modal; the command palette follows the combobox pattern with screen-reader announcements; Library tabs support arrow-key navigation; drag-to-reorder has a keyboard alternative; project colors meet contrast minimums as text in both themes.
- Data safety: if the database becomes read-only (storage quota, private mode), your tasks still load and stay visible with a clear notice, and emergency backup exports your real data instead of an empty file. Undo is now a single transaction; oversized import files are rejected before reading.
- Security: URL capture (`?add=`) no longer saves without your confirmation; response headers tightened.
- Performance: animation code no longer preloads on the first screen; the installed app checks for updates periodically instead of only on reload.
- Portable ZIP: self-contained (its README and license notices work offline), smaller (365 KiB), and the build now fails loudly if an input is missing.
- Docs and release pipeline: documentation consolidated with one home per topic, version references synced from a single source, and releases are gated on checks passing.
- Same database and backup format as 6.1.0; upgrading keeps all data.

Portable ZIP: [task-tracer-6.2.0.zip](https://github.com/muquew/Task-Tracer/releases/download/v6.2.0/task-tracer-6.2.0.zip) with SHA-256 sidecar, on the [v6.2.0 release page](https://github.com/muquew/Task-Tracer/releases/tag/v6.2.0).

## 6.1.0 — 2026-12-11

- New logo: a day arc — today resting on the arc of the day. Single-source SVG with a build script generating every icon size.
- Toasts: the newest feedback always wins; install, update, and toast notices stack without covering each other.
- Language choice now persists reliably across reloads.
- Help page: diagnostics display in full without widening the page.
- Repository and docs cleanup: downloads live only on the releases page, documentation consolidated, portable ZIP is smaller (compressed install screenshots).
- Same database and backup format as 6.0.0; upgrading keeps all data.

Portable ZIP: [task-tracer-6.1.0.zip](https://github.com/muquew/Task-Tracer/releases/download/v6.1.0/task-tracer-6.1.0.zip) with SHA-256 sidecar, on the [v6.1.0 release page](https://github.com/muquew/Task-Tracer/releases/tag/v6.1.0).

## 6.0.0 — 2026-12-11 — total rewrite

The app was rewritten from scratch: React 19 + Vite + TypeScript, Zustand, Motion, Radix primitives, CSS design tokens. Data did not change — see Compatibility.

### Highlights

- New visual design: Apple direction, warm paper background, ink/gray text, single pine-green accent, glass materials; light/dark/system themes.
- Command palette (`Ctrl/Cmd+P`, `Cmd+K`) for views, projects, saved views, and actions; `Ctrl+K` focuses library search, `Ctrl+I` capture details, `Ctrl+M` settings, `j`/`k` row navigation.
- Quick capture with parsed chips and a details handoff into the editor; URL capture (`?capture=1`, `?add=`) and PWA share target.
- Reminder engine: offset/repeat/snooze, in-app toast, system notification, chime and vibration toggles. Delivery while the app is fully closed is not guaranteed (browser limit for local-only apps).
- Semantics changed from 5.x: monthly repeats keep their anchor day across short months (Jan 31 → Feb 28 → Mar 31, previously drifted to Mar 28); reminder repeats are capped at 10 and never fire past 24 hours after the due time (previously repeated forever). Snoozing resets the repeat budget. Two optional task fields carry this (`repeatAnchorDay`, `reminderRepeatCount`); absent when unset, ignored by 5.3.0.
- Settings as a dedicated view (Appearance / Data / Experience / Cleanup / Help): backup freshness indicator, import preview with merge conflicts, recovery-point browser, storage usage, diagnostics export, typed-confirmation data clearing.
- Focus view: a calm single-task screen (complete / postpone / leave, no timer) from Today's next-up card.
- Touch: swipe right to complete, left for snooze/delete; mobile bottom bar and editor sheet.
- Bilingual zh/en throughout, reduced-motion and forced-colors support.

### Information architecture changes

- **Today** is now plan + execution + brief rail (overdue, tomorrow, last-7-days completions with per-day drill-down).
- **Library** replaces the old Tasks screen: list and month calendar, search qualifiers (`project:` `tag:` `due:` `status:` `completed:`), saved views (max 12), batch actions, archive.
- **Project pages** are reached from the sidebar.
- **Removed screens:** Projects overview, standalone Review (its content is the Today brief), and Timeline.
- Accent color skins (iris/ocean/berry) are not carried over; stored values are preserved untouched until pine is explicitly chosen.

### Compatibility

- Same IndexedDB database (`TaskTrackerDB` v2) and same backup format (2.4) as 5.3.0. Upgrading on the same origin keeps tasks, saved views, language, and theme with no migration; 6.0.0 backups import back into 5.3.0.
- Still local-only: no account, no server, no cross-device sync. Export JSON to move devices.

Portable ZIP: [task-tracer-6.0.0.zip](https://github.com/muquew/Task-Tracer/releases/download/v6.0.0/task-tracer-6.0.0.zip) with SHA-256 sidecar, on the [v6.0.0 release page](https://github.com/muquew/Task-Tracer/releases/tag/v6.0.0).

## Earlier versions

5.x and 4.x releases predate this changelog; their portable ZIPs were removed from the repository in 2026-12 and are no longer distributed.
