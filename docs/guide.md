# Task Tracer guide

## Portable ZIP

**Portable ZIP:** download the portable ZIP (`task-tracer-<version>.zip`, with its SHA-256 sidecar) from [GitHub Releases](https://github.com/muquew/Task-Tracer/releases/latest), extract it, and serve the folder over HTTP — opening `index.html` as a file does not work:

```bash
python3 -m http.server 8080 --bind 127.0.0.1   # then open http://127.0.0.1:8080/
```

Note that each origin (domain + port) is its own workspace with its own data; move tasks between them with a JSON backup export/import.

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
- **Honest limits:** clearing site data, ending a private-browsing session, or browser storage cleanup deletes tasks, recovery points, and preferences together. Export a backup before clearing browser data, switching devices, or downgrading. Format details: [data-format.md](data-format.md).

## Offline and installation

Visit once online; after that the app shell is cached by a service worker and the app works fully offline. It installs as a PWA where the browser/OS supports it (standalone window, share target, quick-capture shortcut). Updates are offered in-app and never reload over an unsaved editor draft or pending capture text.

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
Personal non-commercial use is free, including self-hosting for yourself. Commercial use — selling it, bundling it, or running it as part of a paid service — requires prior written permission from muquew. See [LICENSE](../LICENSE).

## Feedback and license

- [Report a bug or suggest a feature](https://github.com/muquew/Task-Tracer/issues/new/choose): include app version, browser/OS, and steps to reproduce, using synthetic tasks. Settings → Help can export a diagnostic report (versions and storage status only, no task content) — review it before sharing, and never post personal backups.
- Security issues: see [Contributing → Security](../.github/CONTRIBUTING.md#security).
- [LICENSE](../LICENSE): personal non-commercial use. Commercial use requires prior written permission from **muquew**. Preserve [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) when redistributing permitted copies.
