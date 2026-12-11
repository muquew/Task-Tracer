# Task Tracer

A local-first task planner that runs entirely in your browser. No account, no server, no sync — your tasks live in IndexedDB on your device and work offline.

[Open app](https://todo.muquew.com/) · [Releases](https://github.com/muquew/Task-Tracer/releases) · [简体中文](README_zh_cn.md)

![Today view](docs/assets/today-light.png)

| Library | Command palette |
| --- | --- |
| ![Task library](docs/assets/library.png) | ![Command palette](docs/assets/palette.png) |

| Editor | Dark theme | Mobile |
| --- | --- | --- |
| ![Task editor](docs/assets/editor.png) | ![Today, dark](docs/assets/today-dark.png) | ![Today on mobile](docs/assets/mobile-today.png) |

## What it is

Version 6.0.0 is a total rewrite (React 19 + Vite + TypeScript) of the 5.x app. The interface is organized around three places:

- **Today** — today's plan, candidates carried over from earlier plans, and a brief rail (overdue, due tomorrow, last-7-days completions). The old standalone Review screen is folded into this brief.
- **Library** — every task as a list or a month calendar, with search, filters, batch actions, archive, and saved views. The old Timeline view is gone.
- **Projects** — one page per project, reached from the sidebar. The old Projects overview screen is gone; project rename/delete lives in the sidebar and project page.

A command palette (`Ctrl/Cmd+P`, or `Cmd+K`) jumps to views, projects, saved views, and actions. Settings is a dedicated view (`Ctrl+M`) with Appearance, Data, Experience, Cleanup, and Help tabs.

## Features

### Quick capture

Type one line; date, time, `#tag`, and `/project` tokens are parsed out of the title:

```text
tomorrow 20:00 Read chapter 4 #study /Personal
明天 20:00 阅读 #学习 /个人
周三 交报告 /"Personal learning" #"Deep work"
12/25 09:00 Book flights
```

- Day words: `today` / `tomorrow` / `yesterday`, 今天 / 明天 / 昨天 / 前天， weekday words （周三 / 星期三 / 礼拜三 = nearest such day including today; 本周三 = this Monday-based week, may be past; 下周三 = next week). Relative words resolve at submission time, not typing time.
- Yearless dates (`12/25`, `12-25`, `12月25日`) resolve to the nearest occurrence today or later; Feb 29 skips non-leap years. Explicit `YYYY/M/D` may be in the past. Impossible dates (2/30) stay in the title as literal text. A time token alone means today at that time.
- `#tag` and `/project` match the longest existing name, so multi-word names you already use work unquoted. Quote a new multi-word name: `/"Personal learning"`.
- The capture shelf shows parsed chips before you commit; **Details** (or `Ctrl+I`) hands the parsed fields into the full editor. Cancelling returns your raw text untouched.
- URL capture: `?capture=1` focuses capture, `?add=TEXT` prefills, `?add=TEXT&save=1` creates immediately. Installed as a PWA, the system share sheet prefills title/text/URL.

Tasks created on Today join today's plan; tasks created in Library or a project page do not.

### Today planning

- Plan candidates: due today, overdue, and unfinished tasks planned on earlier days （此前未完成）. One click adds a candidate to today's plan; removing it from the plan does not delete or reschedule the task.
- **Choose tasks** opens the library in planning mode to add/remove plan entries in bulk, with search and filters still available.
- Completing, editing, snoozing, and deleting work the same as in the library; every action has Undo (`Ctrl/Cmd+Z` or the toast).
- The brief rail shows today's progress, overdue count, tomorrow's load, and completions over the last seven days. Clicking a day opens the library filtered to that day's completions.

### Library search

Plain words match title, description, subtasks, tags, and project (multiple words are ANDed). Qualifiers narrow further and combine freely:

```text
project:"Personal learning" tag:"Deep work"
due:today        due:tomorrow     due:overdue     due:none     due:2026-12-25
status:active    status:completed status:archived status:no-deadline
status:urgent    status:warning
completed:week   completed:2026-12-11
```

`completed:week` covers the last seven local calendar days including today, and includes archived completions. `p:` is a short alias for `project:`. Unquoted multi-word project/tag names resolve by longest known match.

Saved views store a search + filter combination in the sidebar (max 12). They export/import as their own JSON file, separate from the task backup.

### Recurrence and reminders

- Repeat: daily, weekly (chosen weekdays), monthly, yearly, or a custom every-N-days interval (1–365), with pause. Completing a repeating task advances it from its previous saved local date/time, keeping its time zone.
- Reminders: offset before (or after) the due time, optional repeat until done, snooze (10 minutes from menu/swipe). Delivery is an in-app toast plus, with permission, a system notification, chime, and vibration — each toggleable in Settings.
- **Honest limit:** reminders are not guaranteed when the app is fully closed. Browsers do not give a local-only web app a reliable background alarm; keep the app open or installed-and-recently-used for time-critical reminders.

### Editor

Description, subtasks (drag or keyboard reorder), project, tags with suggestions from existing tags, due date/time with time zone, repeat, reminder. On desktop the editor floats beside the list; on narrow screens it becomes a sheet. Swipe right on a row to complete, left for snooze/delete (touch/pen).

### Keyboard

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+P` or `Cmd+K` | Command palette |
| `Ctrl+K` | Focus library search (when visible) |
| `Ctrl+I` | Capture details / new task editor |
| `Ctrl+M` | Settings |
| `Ctrl/Cmd+Z` | Undo last action |
| `j` / `k` or `↑` / `↓` | Move between task rows |
| `Enter` / `Space` on a row | Edit / complete |
| `Esc` | Close dialog, palette, or settings |

### Appearance and language

Light / dark / system theme, Chinese and English interface (switching language never rewrites your task text). Layout adapts from desktop sidebar + brief rail down to a mobile bottom bar. Reduced-motion and forced-colors preferences are respected.

## Data and privacy

- Everything is stored locally in IndexedDB (`TaskTrackerDB`, schema v2) in the current browser profile and origin. Nothing is sent anywhere; there is no analytics, account, or server copy. A different browser, profile, domain, or port is a separate, empty workspace.
- **Upgrading from 5.x:** 6.0.0 reads and writes the same database and the same backup format (2.4) as 5.3.0. Open the new version on the same origin and your tasks, saved views, language, and theme are already there. No migration step, and a 6.0.0 backup can be imported back into 5.3.0.
- **Backup (Settings → Data):** task backup JSON (format 2.4, with integrity checksum), saved-views JSON, and CSV report. The task JSON excludes saved views, appearance preferences, and recovery history; CSV cannot restore tasks. A freshness indicator tracks whether your latest changes are covered by an exported backup (7-day rule).
- **Import:** preview first (counts, source version, duplicate IDs, checksum status), then merge (per-conflict keep/skip/replace) or replace. Replace downloads a snapshot of current data first, and import itself is undoable.
- **Recovery points:** the app keeps up to 10 local checkpoints of the task set (taken before writes, at most every 5 minutes, forced before destructive operations). Restoring one is itself reversible. They share browser storage with your tasks, so they do not replace an exported backup file.
- **Honest limits:** clearing site data, ending a private-browsing session, or browser storage cleanup deletes tasks, recovery points, and preferences together. There is no cross-device sync — moving devices means exporting JSON on one and importing on the other. Export a backup before clearing browser data, switching devices, or downgrading.

## Offline and installation

Visit once online; after that the app shell is cached and the app works fully offline. It installs as a PWA where the browser/OS supports it (standalone window, share target, quick-capture shortcut). Updates are offered in-app and never reload over an unsaved editor draft or pending capture text.

## Run it yourself

### Portable ZIP

Download [task-tracer-6.0.0.zip](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip) ([SHA-256](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip.sha256)).

Download and extract the complete archive, then serve the extracted directory over HTTP (opening `index.html` as a file does not work):

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Open http://127.0.0.1:8080/. On Windows without `python3`, use `py -3 -m http.server 8080 --bind 127.0.0.1`. Verify the ZIP against its accompanying SHA-256 file before use. Note that `127.0.0.1:8080` is its own origin with its own empty workspace — import a JSON backup to bring tasks over.

### From source

Requires Node.js 22+.

```bash
npm ci
npm run dev        # Vite dev server
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build locally
npm test           # Vitest unit tests
npm run typecheck
npm run lint
```

`npm run test:e2e` runs the Playwright behavior suite (Chromium; `npx playwright install chromium` first). `npm run check` runs typecheck + lint + unit tests + the 5.3.0 round-trip proof (`npm run test:roundtrip`).

See [CONTRIBUTING.md](CONTRIBUTING.md) for development rules and [docs/architecture.md](docs/architecture.md) for module layout.

### Deployment

Production (https://todo.muquew.com/) is hosted on Vercel. Merging to `main` deploys automatically — treat a merge to `main` as a release. Keep `vercel.json` so its security headers (CSP and friends) are applied. `vercel.json` builds with `npm run build && node scripts/build-sw.mjs` and serves `dist/`.

Self-hosting: serve the production build from a dedicated HTTPS origin. The service worker, manifest, icons, and fonts must stay together; changing domain or port starts a separate workspace.

## Feedback and license

- [Report a bug or suggest a feature](https://github.com/muquew/Task-Tracer/issues/new/choose): include app version, browser/OS, and steps to reproduce. Settings → Help can export a diagnostic report (versions and storage status only, no task content) — review it before sharing, and never post personal backups.
- Security issues: see [SECURITY.md](SECURITY.md).
- [LICENSE](LICENSE): personal non-commercial use. Commercial use requires prior written permission from **muquew**. Preserve [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) when redistributing permitted copies.
- Changes: [CHANGELOG.md](CHANGELOG.md).
