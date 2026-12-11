<div align="center">

# Task Tracer

**A local-first task planner that lives entirely in your browser — no account, no server, no sync. Your tasks never leave your device.**

[![Release checks](https://github.com/muquew/Task-Tracer/actions/workflows/checks.yml/badge.svg)](https://github.com/muquew/Task-Tracer/actions/workflows/checks.yml)
[![Version](https://img.shields.io/badge/version-6.0.0-1f5c4d)](CHANGELOG.md)
[![License](https://img.shields.io/badge/license-personal%20non--commercial-1f5c4d)](LICENSE)
[![PWA](https://img.shields.io/badge/PWA-installable%20%C2%B7%20offline-1f5c4d)](#offline-and-installation)
[![Local-first](https://img.shields.io/badge/data-IndexedDB%20on--device-1f5c4d)](#your-data)

[Open the app](https://todo.muquew.com/) · [Download portable ZIP](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip) · [Changelog](CHANGELOG.md) · [简体中文](README_zh_cn.md)

<img src="docs/assets/hero.webp" alt="Task Tracer Today view, light and dark themes" width="100%">

</div>

## Why local-first

Most task apps rent you back your own list: an account, a subscription, a server that can shut down or change its terms. Task Tracer is a static web app. Once loaded it works fully offline, stores everything in IndexedDB on your device, and makes no network requests with your data — there is no analytics, no account, and no server copy to leak, sell, or lose. The trade-off is stated plainly: there is no cross-device sync, and backups are files you export yourself. In exchange, the app you open in five years still reads the data you write today.

Version 6.0.0 is a total rewrite (React 19 + Vite + TypeScript) of the 5.x app, with a new design — warm paper, ink, a single pine-green accent, glass materials — over the exact same database and backup format. Upgrading keeps your data; see [Your data](#your-data).

## Quick start

**Use it now:** open [todo.muquew.com](https://todo.muquew.com/) and start typing. Install it as a PWA from your browser menu for an app window, offline use, and share-sheet capture.

**Run it yourself** (Node.js 22+):

```bash
git clone https://github.com/muquew/Task-Tracer.git
cd Task-Tracer
npm ci
npm run dev
```

**Portable ZIP:** download [task-tracer-6.0.0.zip](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip) ([SHA-256](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip.sha256)), extract it, and serve the folder over HTTP — opening `index.html` as a file does not work:

```bash
python3 -m http.server 8080 --bind 127.0.0.1   # then open http://127.0.0.1:8080/
```

Note that each origin (domain + port) is its own workspace with its own data; move tasks between them with a JSON backup export/import.

## Tour

### Today — plan the day, see the brief

Today is plan + execution + brief rail: today's plan grouped by time of day, one-click candidates (due today, overdue, unfinished from earlier plans), a "next up" card, and a brief showing progress, overdue count, tomorrow's load, and the last seven days of completions. Removing a task from today's plan never deletes or reschedules it.

<img src="docs/assets/today-light.webp" alt="Today view with plan, next-up card, and brief rail" width="100%">

### Library — every task, as a list or a calendar

Search, filters, batch actions, archive, and saved views (up to 12, pinned in the sidebar). The month calendar shows the same tasks by due date.

| Library list | Month calendar |
| --- | --- |
| <img src="docs/assets/library.webp" alt="Task library grouped by project"> | <img src="docs/assets/calendar.webp" alt="Library month calendar"> |

Projects are one page each, reached from the sidebar — no separate overview screen to maintain.

### Editor and command palette

The editor covers description, subtasks (drag or keyboard reorder), project, tags with suggestions, due date/time with time zone, recurrence, and reminders. The command palette (`Ctrl/Cmd+P` or `Cmd+K`) jumps to views, projects, saved views, and actions.

| Task editor | Command palette |
| --- | --- |
| <img src="docs/assets/editor.webp" alt="Task editor"> | <img src="docs/assets/palette.webp" alt="Command palette"> |

### Focus and settings

Focus is a calm single-task screen — complete, postpone, or leave; no timer. Settings (`Ctrl+M`) groups Appearance, Data, Experience, Cleanup, and Help; the Data tab is where backups, import, recovery points, and storage status live.

| Focus | Settings → Data |
| --- | --- |
| <img src="docs/assets/focus.webp" alt="Focus view"> | <img src="docs/assets/settings.webp" alt="Settings data tab with backup and recovery"> |

### Dark theme and mobile

Light / dark / system theme, Chinese and English interface (switching language never rewrites your task text), a mobile bottom bar with editor sheet and swipe actions (right to complete, left for snooze/delete), and respect for `prefers-reduced-motion` and forced-colors.

| Dark theme | Mobile |
| --- | --- |
| <img src="docs/assets/today-dark.webp" alt="Today view in dark theme"> | <img src="docs/assets/mobile-today.webp" alt="Today view on mobile" width="260"> |

## Quick capture

Type one line; date, time, `#tag`, and `/project` tokens are parsed out of the title, in English or Chinese:

```text
tomorrow 20:00 Read chapter 4 #study /Personal
明天 20:00 阅读 #学习 /个人
周三 交报告 /"Personal learning" #"Deep work"
12/25 09:00 Book flights
```

- Day words (`today` / `tomorrow`, 今天 / 明天 / 昨天）, weekday words （周三 = nearest such day including today; 本周三 / 下周三 for this/next week), and yearless dates (`12/25`, `12月25日` → nearest occurrence today or later) all resolve at submission time. Impossible dates (2/30) stay in the title as literal text; a time token alone means today at that time.
- `#tag` and `/project` match the longest existing name, so multi-word names you already use work unquoted. Quote a new multi-word name: `/"Personal learning"`.
- Parsed chips preview the result before you commit; **Details** (or `Ctrl+I`) hands the fields into the full editor, and cancelling returns your raw text untouched.
- URL capture for launchers and shortcuts: `?capture=1` focuses capture, `?add=TEXT` prefills, `?add=TEXT&save=1` creates immediately. Installed as a PWA, the system share sheet prefills title/text/URL.

Tasks created on Today join today's plan; tasks created in Library or a project page do not.

## Search

Plain words match title, description, subtasks, tags, and project (multiple words are ANDed). Qualifiers narrow further and combine freely:

```text
project:"Personal learning" tag:"Deep work"
due:today        due:tomorrow     due:overdue     due:none     due:2026-12-25
status:active    status:completed status:archived status:no-deadline
status:urgent    status:warning
completed:week   completed:2026-12-11
```

`completed:week` covers the last seven local calendar days including today, archived completions included. `p:` is a short alias for `project:`. Saved views store a search + filter combination in the sidebar and export/import as their own JSON file, separate from the task backup.

## Recurrence and reminders

- **Repeat:** daily, weekly (chosen weekdays), monthly, month-end, or a custom every-N-days interval (1–365), with pause. Completing a repeating task advances it from its previous saved local date/time, keeping its time zone. Monthly repeats keep their anchor day across short months: Jan 31 → Feb 28 → Mar 31.
- **Reminders:** offset before (or after) the due time, optional repeat (capped at 10 repeats and never past 24 hours after the due time — the task stays, the nagging stops), snooze (resets the repeat budget). Delivery is an in-app toast plus, with permission, a system notification, chime, and vibration — each toggleable in Settings.
- **Honest limit:** reminders are not guaranteed when the app is fully closed. Browsers do not give a local-only web app a reliable background alarm; keep the app open or installed-and-recently-used for time-critical reminders.

## Keyboard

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

Every action — complete, edit, snooze, delete, import, restore — is undoable from the toast or `Ctrl/Cmd+Z`.

## Your data

- **Storage:** everything lives in IndexedDB (`TaskTrackerDB`, schema v2) in the current browser profile and origin. Nothing is sent anywhere. A different browser, profile, domain, or port is a separate, empty workspace.
- **Backup (Settings → Data):** task backup JSON (format 2.4, FNV-1a integrity checksum), saved-views JSON, and a CSV report. The task JSON excludes saved views, appearance preferences, and recovery history; CSV cannot restore tasks. A freshness indicator tracks whether your latest changes are covered by an exported backup (7-day rule).
- **Import:** preview first (counts, source version, duplicate IDs, checksum status), then merge with per-conflict keep/skip/replace, or replace — which downloads a snapshot of current data first. Import itself is undoable.
- **Recovery points:** up to 10 local checkpoints of the task set, taken before writes (at most every 5 minutes, forced before destructive operations). Restoring one is itself reversible. They share browser storage with your tasks, so they do not replace an exported backup file.
- **Upgrading from 5.x:** 6.0.0 reads and writes the same database and the same backup format (2.4) as 5.3.0. Open the new version on the same origin and your tasks, saved views, language, and theme are already there — no migration step, and a 6.0.0 backup imports back into 5.3.0.
- **Honest limits:** clearing site data, ending a private-browsing session, or browser storage cleanup deletes tasks, recovery points, and preferences together. Export a backup before clearing browser data, switching devices, or downgrading. Format details: [docs/data-format.md](docs/data-format.md).

## Offline and installation

Visit once online; after that the app shell is cached by a service worker and the app works fully offline. It installs as a PWA where the browser/OS supports it (standalone window, share target, quick-capture shortcut). Updates are offered in-app and never reload over an unsaved editor draft or pending capture text.

## Architecture

Static PWA, no backend. Runtime dependencies are React, Zustand, Motion, and Radix primitives; fonts are self-hosted, so the app makes no third-party requests.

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

`domain/` is pure logic with no DOM or storage; `data/` is the compatibility surface shared with 5.3.0; views render store snapshots and never touch IndexedDB directly. Full map and contracts: [docs/architecture.md](docs/architecture.md).

## Development

Requires Node.js 22+. See [docs/development.md](docs/development.md) and [CONTRIBUTING.md](CONTRIBUTING.md) for setup, rules, and the data-compatibility red lines.

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Typecheck + production build into `dist/` (incl. service worker) |
| `npm run preview` | Serve the production build locally |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright behavior suite (Chromium; `npx playwright install chromium` first) |
| `npm run test:a11y` | axe-core accessibility audit, serious/critical gate |
| `npm run test:roundtrip` | 5.3.0 fixtures import → store → export, zero field differences |
| `npm run check` | Typecheck + lint + unit tests + round-trip proof |
| `npm run build:release` | Production build + portable ZIP with SHA-256 |

Production ([todo.muquew.com](https://todo.muquew.com/)) is hosted on Vercel; merging to `main` deploys automatically, so a merge is a release. Self-hosting: serve the production build from a dedicated HTTPS origin and keep `vercel.json` (or equivalent security headers) in place; the service worker, manifest, icons, and fonts must stay together.

## FAQ

**Is there sync between my phone and computer?**
No — that is the point, and the cost. There is no account and no server, so nothing syncs. To move devices, export a JSON backup on one and import it on the other. Each device then has its own independent workspace.

**Will reminders fire when the app is closed?**
Not reliably. A local-only web app has no dependable background alarm in the browser. Reminders deliver while the app is open (toast, and with permission a system notification, chime, vibration); an installed, recently used PWA may also deliver, but do not rely on it for anything critical.

**How safe is my data?**
It never leaves your device, and the app guards it locally: transactional writes with optimistic-concurrency checks, up to 10 recovery checkpoints, import previews with checksum verification, and undo for destructive actions. What it cannot survive is you (or the browser) clearing site data — recovery points live in the same storage. Export a JSON backup regularly; the app shows a freshness indicator when your latest changes are not covered by one.

**Which browsers are supported?**
Any modern evergreen browser with IndexedDB and service workers. The automated behavior and accessibility suites run in Chromium; PWA installation depends on the browser/OS (on iOS, use Share → Add to Home Screen).

**I used 5.x. Do I lose anything upgrading?**
No. 6.0.0 uses the same database and backup format as 5.3.0 on the same origin — tasks, saved views, language, and theme carry over with no migration, and backups round-trip in both directions. Removed screens (Projects overview, standalone Review, Timeline) are interface changes only; Review's content is Today's brief rail.

**Can I use it commercially or self-host it for my team?**
Personal non-commercial use is free, including self-hosting for yourself. Commercial use — selling it, bundling it, or running it as part of a paid service — requires prior written permission from muquew. See [LICENSE](LICENSE).

## Feedback and license

- [Report a bug or suggest a feature](https://github.com/muquew/Task-Tracer/issues/new/choose): include app version, browser/OS, and steps to reproduce, using synthetic tasks. Settings → Help can export a diagnostic report (versions and storage status only, no task content) — review it before sharing, and never post personal backups.
- Security issues: see [SECURITY.md](SECURITY.md).
- [LICENSE](LICENSE): personal non-commercial use. Commercial use requires prior written permission from **muquew**. Preserve [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) when redistributing permitted copies.
