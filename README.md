<div align="center">

<img src="public/fav/task-tracer.svg" alt="Task Tracer" width="80" height="80">

# Task Tracer

**Plan today. Nothing leaves your device.**

A quiet local-first planner for the day in front of you — capture in one line,
plan the morning and evening, then trace what actually got done. No account,
no server, no sync: your tasks live in your browser and work offline.

[Open the app](https://todo.muquew.com/) · [简体中文](README_zh_cn.md)

<img src="docs/assets/hero.webp" alt="Task Tracer Today view, light and dark" width="100%">

</div>

## One day, traced end to end

<table>
<tr><td width="50%"><img src="docs/assets/library.webp" alt="Library with search, filters, and saved views"></td><td width="50%"><strong>Find anything in seconds</strong><br><br>Library search understands <code>project:</code>, <code>tag:</code>, <code>due:</code>, and <code>status:</code>. Saved views, batch actions, archive, and a month calendar keep the long list calm.</td></tr>
<tr><td width="50%"><strong>Capture without breaking flow</strong><br><br>Type <code>tomorrow 10:00 meeting #work /Lab</code> and the date, tag, and project parse as you go. The command palette reaches every view and action from the keyboard.</td><td width="50%"><img src="docs/assets/palette.webp" alt="Command palette"></td></tr>
<tr><td width="50%"><img src="docs/assets/focus.webp" alt="Focus view with one task"></td><td width="50%"><strong>Finish, then see the trace</strong><br><br>Focus shows one task and nothing else. Recurrence keeps its anchor day, reminders repeat with a cap, and Today's brief closes the loop.</td></tr>
</table>

## Screens

| Calendar | Editor |
| --- | --- |
| <img src="docs/assets/calendar.webp" alt="Calendar month view"> | <img src="docs/assets/editor.webp" alt="Task editor"> |

| Dark | Mobile |
| --- | --- |
| <img src="docs/assets/today-dark.webp" width="760" alt="Today view in dark theme"> | <img src="docs/assets/mobile-today.webp" alt="Today view on mobile" width="240"> |

## Quick start

Open [todo.muquew.com](https://todo.muquew.com/), install it as a PWA if you
like, and capture your first task: `tomorrow 10:00 meeting #work /Lab`.
Your data stays on-device; export a JSON backup any time from Settings.

Run it yourself (Node.js 22+):

```bash
git clone https://github.com/muquew/Task-Tracer.git
cd Task-Tracer && npm ci && npm run dev
```
