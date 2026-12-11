# Changelog

All notable changes to Task Tracer are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/); versions match `package.json` and the portable ZIP names on the [releases page](https://github.com/muquew/Task-Tracer/releases).

## Unreleased

Today is the desk, the library is the warehouse — and the warehouse does not disturb you. Eleven planning-semantics decisions, no version bump yet:

- Future-dated capture on Today (including `?add=` / share) is planned for that date in the library with an undo toast, instead of landing on today's desk; no-date, today and past-dated captures stay on the desk.
- The rail's next deadline and overdue list cover only today-planned tasks, with honest labels and a quiet empty state; warehouse deadlines stay in the library.
- Tomorrow preview and week stats moved out of Today's main flow into a review brief that is collapsed by default.
- Unfinished tasks from an earlier plan return to the library on a new day (one-time note; due dates and history kept).
- Deadline reminders still default to 15 minutes before due, but sound and vibration are now off by default — an explicitly stored on-setting is respected, and each task can opt in individually in its editor.
- The sidebar keeps only the today count; other counts no longer nag from the chrome.
- Example tasks seed one on today's desk and the rest in the library, teaching the pick flow.
- Clicking a reminder notification opens Focus for that task (Today when several notifications are pending), and snoozing postpones the plan too — `focusDate` moves to the snoozed day, and every snooze label says “Snooze reminder & plan”.
- A recurring task's next occurrence (including skips) is auto-planned on its due date.
- Batch-adding to today beyond 8 planned tasks adds a gentle “today is getting full” hint; it never blocks.
- The library calendar shows planned days with a hollow-ring marker distinct from the due dot, with a bilingual legend; the day filter matches due-or-planned.

Same database and backup format; the per-task sound/vibration opt-ins are optional fields, absent when off, ignored by older builds.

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
