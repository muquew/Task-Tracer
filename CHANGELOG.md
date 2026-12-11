# Changelog

All notable changes to Task Tracer are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/); versions match `package.json` and the portable ZIP names in `public/downloads/`.

## 6.0.0 — total rewrite

The app was rewritten from scratch: React 19 + Vite + TypeScript, Zustand, Motion, Radix primitives, CSS design tokens. Data did not change — see Compatibility.

### Highlights

- New visual design (baseline v3): Apple direction, warm paper background, ink/gray text, single pine-green accent, glass materials; light/dark/system themes.
- Command palette (`Ctrl/Cmd+P`, `Cmd+K`) for views, projects, saved views, and actions; `Ctrl+K` focuses library search, `Ctrl+I` capture details, `Ctrl+M` settings, `j`/`k` row navigation.
- Quick capture with parsed chips and a details handoff into the editor; URL capture (`?capture=1`, `?add=`, `?add=&save=1`) and PWA share target.
- Reminder engine: offset/repeat/snooze, in-app toast, system notification, chime and vibration toggles. Delivery while the app is fully closed is not guaranteed (browser limit for local-only apps).
- Semantics changed from 5.x (Jason's call, no legacy preservation): monthly repeats keep their anchor day across short months (Jan 31 → Feb 28 → Mar 31, previously drifted to Mar 28); reminder repeats are capped at 10 and never fire past 24 hours after the due time (previously repeated forever). Snoozing resets the repeat budget. Two optional task fields carry this (`repeatAnchorDay`, `reminderRepeatCount`); absent when unset, ignored by 5.3.0.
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

Portable ZIP: [task-tracer-6.0.0.zip](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip) ([SHA-256](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip.sha256)).

## Earlier versions

5.x and 4.x releases predate this changelog. Their portable ZIPs and SHA-256 checksums remain in the downloads archive (`public/downloads/`, 4.15.1–5.3.0) and on the [releases page](https://github.com/muquew/Task-Tracer/releases).
