/**
 * Week-review export: the collapsed Review brief (decision 3) as
 * Markdown the user can paste into a weekly report and then let go.
 * Pure string assembly over data the brief already shows — last
 * 7 days' completions (by completedAt local day, same window and
 * counting as the brief's bars) plus tomorrow's preview. No new
 * stats, no stored state; the caller owns date math and labels.
 */
import type { Task } from './types';

export interface WeekReviewDay {
  /** Device-local YYYY-MM-DD. */
  key: string;
  /** Tasks completed that local day, any order. */
  tasks: readonly Task[];
}

export interface WeekReviewInput {
  /** e.g. 回顾 / Review — heading is `{heading} · {first} – {last}`. */
  heading: string;
  /** Exactly the brief's window, oldest first, today last. */
  days: readonly WeekReviewDay[];
  tomorrowLabel: string;
  tomorrowKey: string;
  /** Tomorrow's planned tasks, already in display order. */
  tomorrowTasks: readonly Task[];
}

/** One line, whatever the user typed: names/projects/tags may carry
 * newlines or Markdown that would break the list structure. */
function inline(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function line(task: Task, done: boolean): string {
  const meta = [
    task.project ? `/${inline(task.project)}` : '',
    ...task.tags.map((tag) => `#${inline(tag)}`),
  ]
    .filter(Boolean)
    .join(' ');
  return `- [${done ? 'x' : ' '}] ${inline(task.name)}${meta ? ` · ${meta}` : ''}`;
}

export function buildWeekReviewMarkdown(input: WeekReviewInput): string {
  const { days } = input;
  const first = days[0]?.key ?? input.tomorrowKey;
  const last = days[days.length - 1]?.key ?? input.tomorrowKey;
  const out: string[] = [`# ${input.heading} · ${first} – ${last}`];

  for (const day of days) {
    if (day.tasks.length === 0) continue;
    const sorted = [...day.tasks].sort(
      (a, b) =>
        (a.completedAt ?? '').localeCompare(b.completedAt ?? '') ||
        a.order - b.order,
    );
    out.push('', `## ${day.key}`, ...sorted.map((t) => line(t, true)));
  }

  if (input.tomorrowTasks.length > 0) {
    out.push(
      '',
      `## ${input.tomorrowLabel} · ${input.tomorrowKey}`,
      ...input.tomorrowTasks.map((t) => line(t, false)),
    );
  }

  return `${out.join('\n')}\n`;
}
