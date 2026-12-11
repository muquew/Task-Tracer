/**
 * Planning semantics: 今天是桌面，任务库是仓库，仓库不打扰.
 * `focusDate` is the planned date (device-local YYYY-MM-DD);
 * focusDate === today puts a task on the desk, any other value
 * (null or a future date) keeps it in the library until its day.
 */
import type { Task } from './types';

/** Beyond this many active tasks planned today, the desk is "full":
 * adding more still works, it just earns a gentle hint. */
export const TODAY_FULL_THRESHOLD = 8;

export interface CapturePlan {
  focusDate: string | null;
  /** True when a future-dated capture was rerouted off today's desk. */
  reroutedToLibrary: boolean;
}

/**
 * Where a quick capture lands.
 * - Library/project capture (focusToday=false): unplanned, waits.
 * - Today capture with a future parsed date: planned for that date
 *   in the library, NOT on today's desk (decision 1). ?add=/share
 *   captures land on Today, so they take this same path.
 * - Today capture with no date, today's date, or a past date: on
 *   today's desk. A past date is already overdue — it needs
 *   attention now, so only future dates reroute.
 */
export function capturePlan(
  focusToday: boolean,
  parsedDate: string | null,
  todayKey: string,
): CapturePlan {
  if (!focusToday) return { focusDate: null, reroutedToLibrary: false };
  if (parsedDate !== null && parsedDate > todayKey) {
    return { focusDate: parsedDate, reroutedToLibrary: true };
  }
  return { focusDate: todayKey, reroutedToLibrary: false };
}

export interface RolloverResult {
  tasks: Task[];
  /** Active tasks whose stale plan was returned to the library. */
  returned: Task[];
}

/**
 * Day rollover (decision 4): active tasks planned for a day that has
 * passed return to the library (focusDate cleared; every other
 * field, including due date and history, is kept). Completed and
 * archived tasks keep their planned date — that is history, not a
 * stale plan. Idempotent: a second run returns nothing.
 */
export function returnOverduePlanned(
  tasks: readonly Task[],
  todayKey: string,
): RolloverResult {
  const returned: Task[] = [];
  const next = tasks.map((task) => {
    if (
      task.completed ||
      task.archived ||
      task.focusDate === null ||
      task.focusDate >= todayKey
    ) {
      return task;
    }
    const unplanned = { ...task, focusDate: null };
    returned.push(unplanned);
    return unplanned;
  });
  return { tasks: returned.length > 0 ? next : [...tasks], returned };
}

/** Active tasks on today's desk. */
export function plannedTodayCount(
  tasks: readonly Task[],
  todayKey: string,
): number {
  return tasks.filter(
    (t) => !t.completed && !t.archived && t.focusDate === todayKey,
  ).length;
}

export function isTodayFull(tasks: readonly Task[], todayKey: string): boolean {
  return plannedTodayCount(tasks, todayKey) > TODAY_FULL_THRESHOLD;
}

/**
 * The one-time "returned to the library" note, persisted so it is
 * shown once per rollover batch and never nags after dismissal.
 * A record from an earlier day is stale and reads as absent.
 */
export interface ReturnedNote {
  date: string;
  count: number;
  seen: boolean;
}

export function parseReturnedNote(
  raw: string | null,
  todayKey: string,
): ReturnedNote | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ReturnedNote>;
    if (
      parsed.date !== todayKey ||
      typeof parsed.count !== 'number' ||
      parsed.count <= 0
    ) {
      return null;
    }
    return { date: todayKey, count: parsed.count, seen: parsed.seen === true };
  } catch {
    return null;
  }
}
