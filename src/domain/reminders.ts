import type { Task } from '../data/types';

/**
 * Reminder scheduling (§ reminders). Pure decisions; delivery side effects
 * (Notification, sound, vibration, conditional persistence) live in the
 * store/engine layer so this can be unit-tested with a fake clock.
 *
 * Semantics preserved from v5.3.0:
 * - reminderOffset is minutes before dueAt; exactly -1 means off, while
 *   other negative values (e.g. -2.5) mean after the due instant.
 * - reminderRepeat > 0 re-reminds that many minutes after lastReminderAt.
 * - snoozedUntil defers delivery; once it passes, the reminder is due
 *   even if the ordinary trigger is still in the future (menu snooze).
 * - one-time reminders dedupe through persisted lastReminderAt.
 */

export interface ReminderCandidate {
  task: Task;
  /** Instant this delivery became due (epoch ms). */
  triggerAt: number;
  /** Stable identity checked again inside the delivery transaction. */
  key: string;
  snoozedUntil: string | null;
  lastReminderAt: string | null;
}

export function reminderKey(task: Task): string {
  return [
    task.id,
    task.dueAt ?? '',
    task.reminderOffset,
    task.reminderRepeat,
  ].join('|');
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

export function isReminderEnabled(task: Task): boolean {
  return (
    !task.completed &&
    !task.archived &&
    task.dueAt !== null &&
    Number.isFinite(task.reminderOffset) &&
    task.reminderOffset !== -1
  );
}

/** Next instant at which this task should deliver, or null if never. */
export function nextReminderAt(task: Task, now: number): number | null {
  if (!isReminderEnabled(task)) return null;
  const dueAt = parseTime(task.dueAt);
  if (dueAt === null) return null;
  const initial = dueAt - task.reminderOffset * 60_000;
  const snoozedUntil = parseTime(task.snoozedUntil);
  const lastReminderAt = parseTime(task.lastReminderAt);

  if (snoozedUntil !== null && snoozedUntil > now) return snoozedUntil;
  if (
    snoozedUntil !== null &&
    snoozedUntil <= now &&
    (lastReminderAt === null || lastReminderAt < snoozedUntil)
  ) {
    return snoozedUntil;
  }
  // Legacy delivery window: an ordinary first reminder more than
  // 30 minutes past due is missed, not delivered late. Snooze (above)
  // and repeat deliveries are exempt.
  if (lastReminderAt === null && snoozedUntil === null && now > dueAt + 30 * 60_000) {
    return null;
  }
  if (lastReminderAt !== null) {
    if (Number.isFinite(task.reminderRepeat) && task.reminderRepeat > 0) {
      return lastReminderAt + task.reminderRepeat * 60_000;
    }
    return null;
  }
  return initial;
}

export function dueReminders(tasks: readonly Task[], now: number): ReminderCandidate[] {
  const candidates: ReminderCandidate[] = [];
  for (const task of tasks) {
    const triggerAt = nextReminderAt(task, now);
    if (triggerAt === null || triggerAt > now) continue;
    candidates.push({
      task,
      triggerAt,
      key: reminderKey(task),
      snoozedUntil: task.snoozedUntil,
      lastReminderAt: task.lastReminderAt,
    });
  }
  return candidates.sort((a, b) => a.triggerAt - b.triggerAt || a.task.id - b.task.id);
}

/** Earliest future wake-up across tasks; null when nothing is scheduled. */
export function nextReminderWakeAt(tasks: readonly Task[], now: number): number | null {
  let next: number | null = null;
  for (const task of tasks) {
    const at = nextReminderAt(task, now);
    if (at === null || at <= now) continue;
    if (next === null || at < next) next = at;
  }
  return next;
}
