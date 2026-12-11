# Changelog

All notable changes to Task Tracer are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/); versions match `package.json` and the portable ZIP names on the [releases page](https://github.com/muquew/Task-Tracer/releases).

## Unreleased

Today is the desk, the library is the warehouse.

- Future-dated capture on Today goes to the library, planned for that date.
- The rail speaks only about today; tomorrow and this week live in the review brief.
- Unfinished planned tasks return to the library on a new day.
- Reminder sound and vibration are off until you turn them on, globally or per task.
- The sidebar keeps only the today count.
- Example tasks seed one on the desk, the rest in the library.
- Tapping a reminder opens Focus; snoozing postpones the plan too.
- A recurring task's next occurrence is planned for its date.
- Adding more than 8 tasks to today earns a "today is getting full" hint.
- The library calendar marks planned days alongside due days.
- Pages stay clean: explanations live once in Help, reached by the info icon beside a block; placeholders and labels carry no lessons.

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
