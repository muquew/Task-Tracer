# Task Tracer guide

## Portable ZIP

Download from [GitHub Releases](https://github.com/muquew/Task-Tracer/releases/latest), extract, serve over HTTP (opening `index.html` as a file does not work):

```bash
python3 -m http.server 8080 --bind 127.0.0.1   # then open http://127.0.0.1:8080/
```

Each origin (domain + port) is a separate workspace with separate data; move tasks with a JSON backup export/import.

## Quick capture

One line; date, time, `#tag`, and `/project` are parsed out of the title, in English or Chinese:

```text
tomorrow 20:00 Read chapter 4 #study /Personal
明天 20:00 阅读 #学习 /个人
周三 交报告 /"Personal learning" #"Deep work"
12/25 09:00 Book flights
```

- Day words (`today` / `tomorrow`, 今天 / 明天 / 昨天）, weekday words （周三 = nearest such day including today; 本周三 / 下周三 for this/next week), yearless dates (`12/25`, `12月25日` → nearest occurrence today or later) resolve at submission. Impossible dates (2/30) stay literal; a time alone means today at that time.
- `#tag` / `/project` match the longest existing name, so known multi-word names work unquoted. Quote a new one: `/"Personal learning"`.
- Parsed chips preview before you commit; **Details** (or `Ctrl+I`) hands fields to the editor, cancelling returns the raw text.
- URL capture: `?capture=1` focuses capture, `?add=TEXT` prefills, `?add=TEXT&save=1` creates immediately. Installed as a PWA, the share sheet prefills title/text/URL.
- Tasks created on Today join today's plan; tasks created in Library or a project page do not.

## Search

Plain words match title, description, subtasks, tags, project (ANDed). Qualifiers combine freely:

```text
project:"Personal learning" tag:"Deep work"
due:today        due:tomorrow     due:overdue     due:none     due:2026-12-25
status:active    status:completed status:archived status:no-deadline
status:urgent    status:warning
completed:week   completed:2026-12-11
```

`completed:week` = last seven local calendar days including today, archived completions included. `p:` aliases `project:`. Saved views (search + filters, max 12) live in the sidebar and export/import as their own JSON, separate from the task backup.

## Recurrence and reminders

- **Repeat:** daily, weekly (chosen weekdays), monthly, month-end, or every N days (1–365), with pause. Completing advances from the previous saved local date/time, keeping its time zone. Monthly repeats keep the anchor day: Jan 31 → Feb 28 → Mar 31.
- **Reminders:** offset before/after due, optional repeat (max 10, never past 24 hours after due; snooze resets the budget). In-app toast plus optional system notification, chime, vibration (Settings toggles).
- Reminders are **not guaranteed when the app is fully closed** — a local-only web app has no reliable background alarm.

## Keyboard

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+P` or `Cmd+K` | Command palette |
| `Ctrl+K` | Focus library search (when visible) |
| `Ctrl+I` | Capture details / new task editor |
| `Ctrl+M` | Settings |
| `Ctrl/Cmd+Z` | Undo |
| `j` / `k` or `↑` / `↓` | Move between task rows |
| `Enter` / `Space` on a row | Edit / complete |
| `Esc` | Close dialog, palette, or settings |

Complete, edit, snooze, delete, import, restore are all undoable (toast or `Ctrl/Cmd+Z`).

## Your data

- **Storage:** IndexedDB (`TaskTrackerDB` v2) in the current browser profile and origin. Nothing is sent anywhere. Different browser/profile/domain/port = separate empty workspace. Clearing site data deletes tasks, recovery points, and preferences together.
- **Backup (Settings → Data):** task JSON (format 2.4, FNV-1a checksum), saved-views JSON, CSV report (cannot restore). Task JSON excludes saved views, appearance, recovery history. A freshness indicator shows whether recent changes are covered by an export (7-day rule).
- **Import:** preview first (counts, source version, duplicate IDs, checksum), then merge (per-conflict keep/skip/replace) or replace (downloads a snapshot of current data first). Undoable.
- **Recovery points:** up to 10 checkpoints before writes (at most every 5 minutes, forced before destructive operations); restoring is itself reversible. Same storage as tasks — not a substitute for an exported backup.
- **Upgrading from 5.x:** same database and backup format as 5.3.0. Same origin = tasks, saved views, language, theme already there; 6.0.0 backups import back into 5.3.0.
- Format details: [data-format.md](data-format.md).

## Offline, install, sync

Visit once online; the service worker caches the shell and the app then works fully offline. Installs as a PWA where supported (standalone window, share target, capture shortcut). Updates are offered in-app and never reload over an unsaved draft.

There is **no sync** between devices — no account, no server. Move devices by exporting a JSON backup on one and importing on the other.

## Feedback and license

- Bugs/features: [Issues](https://github.com/muquew/Task-Tracer/issues/new/choose) with app version, browser/OS, reproduction steps, synthetic tasks. Settings → Help exports a diagnostic report (versions and storage status only) — review before sharing; never post personal backups.
- Security: [Contributing → Security](../.github/CONTRIBUTING.md#security).
- [LICENSE](../LICENSE): personal non-commercial use, including self-hosting for yourself. Commercial use requires prior written permission from **muquew**. Preserve [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) when redistributing permitted copies.
