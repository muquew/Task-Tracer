# Changelog

All notable changes to Task Tracer are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/); versions match `package.json` and the portable ZIP names on the [releases page](https://github.com/muquew/Task-Tracer/releases).

## Unreleased

## 6.3.1 — 2026-12-13

### Changed

- Relicensed from the personal non-commercial license to
  AGPL-3.0-or-later. Earlier releases remain under their original
  license. Settings → Help & about now links to the source code.

## 6.3.0 — 2026-12-12

The today round: core alignment, icons and themes, shortcuts, intro,
and a full bilingual rewrite. Same database and backup format as 6.2.0.

### Added

- A three-step first-run intro — add, pick for today, focus — skippable,
  shown once, replayable from Settings or Help.
- Five accent colors (pine, amber, indigo, rose, slate) and three more
  themes (warm paper, night blue, high contrast), in Settings → General.
- A day-arc icon family: Today, add to today, Focus, and back to the
  library each get their own mark, with small animations that respect
  reduced-motion settings.
- Review: tomorrow's tasks, the last 7 days as a bar chart, and how many
  of those days had a completion. Collapsed by default.
- Project colors: rename a project or give it one of 8 colors from its
  library header. The choice stays on this device.
- The calendar marks planned days as well as due days. Tap a day to see
  its tasks, or + to add one.
- "Choose for today" and "Start focus" in the command palette.
- A quiet "today is getting full" note when more than 8 tasks are planned.
- The ⓘ beside a section opens the matching Help chapter and highlights
  it, so pages themselves stay clean.
- English quick add understands weekdays, month names, and am/pm:
  "Meeting on next Friday at 3:30 pm" just works.
- Copy this week's review as Markdown from Review — what got done,
  grouped by day, plus tomorrow. Paste it into a weekly report.

### Changed

- On mobile, the bottom + opens an add sheet, the library's add bar sits
  above the bottom bar, and add-to-today is always visible. Toasts no
  longer cover open sheets; deleting in the editor asks first.
- Keyboard: one Tab stop per task list, j/k to move.
- Hardening: repeat chains survive archived occurrences, imports have
  size limits, damaged local settings repair themselves, double submits
  cannot duplicate a task, and large libraries stay responsive.
- Planning: a future-dated task added on Today goes to the library for
  that date; anything unfinished returns to the library overnight; a
  recurring task's next occurrence is planned for its date. Example tasks
  seed one on the desk, the rest in the library.
- The sidebar and Today cover today only. Tomorrow and this week live
  under Review, and Next up sits in Today's main column.
- The editor shows name, planned date, and due date first; the rest is
  under "More". Repeat is daily / weekly on chosen days / monthly /
  every N days, with pause and resume in the task menu.
- Library filters are status only. Filter by project or tag through
  search (`project:` / `tag:`) or the sidebar. A project is the library
  filtered to it; adding there files the task under that project.
- Settings is four tabs: General (language, appearance, intro replay),
  Reminders, Data (backup, cleanup, recovery points, diagnostics), and
  Help & about (help, shortcuts, version, updates, install, examples).
- Reminders are quiet by default: sound and vibration stay off until you
  turn them on, for everything or for one task. Tapping a reminder opens
  Focus; snoozing moves the plan too.
- Backup freshness is just its age ("last backup 3 days ago"). Merging an
  import keeps both same-name tasks; no strategy picker.
- Shortcuts share one registry, so bindings, the Help table, and hints
  always agree. `Mod` shows as ⌘ on Apple platforms, Ctrl elsewhere.
  - Command palette: `Ctrl/Cmd+P` or `Cmd+K` → `Mod+K`. `Ctrl+K` no
    longer jumps to library search; `Mod+P` no longer hijacks print.
  - Library search: `Ctrl+K` → `/`. Settings: `Ctrl+M` → `Mod+,`.
  - New task for today: `Ctrl+I` → `Mod+I` (⌘I works now).
  - New: `C` quick add, `Mod+1` Today, `Mod+2` Library, `?` Help.
  - On a focused task row: `J`/`K` move, `Enter` edit, `Space`
    complete/restore, `F` Focus, `T` add to / remove from Today.
  - Unchanged: `Mod+Z` undo, `Esc` close.
- Tasks that return to the library overnight show first under
  "Planned before" when you choose for today. A task with a date but
  no time no longer reminds you at 23:44.
- The tagline is about today now: "Plan today. Let the rest wait." /
  计划今天，其余放下。

### Removed

- Saved views as a feature (sidebar, library, settings, palette,
  import/export). Their data is still kept so old backups round-trip;
  see [data-format.md](data-format.md).
- Sidebar presets that counted the whole library, CSV export, and the
  standalone project page.
- The old Settings pages for experience and cleanup (cleanup moved into
  Data), the reminder repeat-interval control (the 10-repeat / 24-hour
  cap still applies), and separate sound/vibration switches (now one).
- The old Sun / Target / Flag icons.

Portable ZIP: [task-tracer-6.3.0.zip](https://github.com/muquew/Task-Tracer/releases/download/v6.3.0/task-tracer-6.3.0.zip) with SHA-256 sidecar, on the [v6.3.0 release page](https://github.com/muquew/Task-Tracer/releases/tag/v6.3.0).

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
