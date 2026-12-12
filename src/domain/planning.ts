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
 * field, including due date and history, is kept). The date they
 * were planned for survives in returnedFromFocusDate so the choose
 * sheet can still surface them first as previously planned —
 * clearing focusDate alone would bury them among warehouse tasks.
 * Completed and archived tasks keep their planned date — that is
 * history, not a stale plan. Idempotent: a second run returns
 * nothing (focusDate is already null; the marker stays until the
 * user plans or unplans the task again).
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
    const unplanned = {
      ...task,
      focusDate: null,
      returnedFromFocusDate: task.focusDate,
    };
    returned.push(unplanned);
    return unplanned;
  });
  return { tasks: returned.length > 0 ? next : [...tasks], returned };
}

/**
 * Carryover for the choose sheet: an active task that was planned
 * for a day that has passed and has not been re-planned since.
 * Two shapes count — returned at rollover (focusDate cleared,
 * returnedFromFocusDate set) and not-yet-returned (stale focusDate
 * still stored, e.g. read-only storage or a fresh import before
 * rollover runs). A task planned for today or a future day is a
 * live decision, never carryover, marker or not.
 */
export function isCarryover(task: Task, todayKey: string): boolean {
  if (!isActiveTask(task)) return false;
  if (task.focusDate !== null && task.focusDate >= todayKey) return false;
  if (task.focusDate !== null) return true; // stale plan, not yet returned
  return (
    task.returnedFromFocusDate !== undefined &&
    task.returnedFromFocusDate < todayKey
  );
}

export interface ChooseSheetGroups {
  /** Previously planned, returned unplanned — shown first. */
  carryover: Task[];
  /** Everything else pickable: unplanned or planned for a future day. */
  candidates: Task[];
}

function byDueThenOrderSheet(a: Task, b: Task): number {
  const da = a.dueAt ?? '9999';
  const db = b.dueAt ?? '9999';
  return da.localeCompare(db) || a.order - b.order;
}

/**
 * Choose-sheet grouping: carryover first under its own heading, so
 * a returned task with no (or a far-off) due date never sorts
 * behind future-due warehouse tasks. Tasks planned for today are
 * already on the desk and appear in neither group.
 */
export function chooseSheetGroups(
  tasks: readonly Task[],
  todayKey: string,
): ChooseSheetGroups {
  const carryover: Task[] = [];
  const candidates: Task[] = [];
  for (const task of tasks) {
    if (!isActiveTask(task) || task.focusDate === todayKey) continue;
    (isCarryover(task, todayKey) ? carryover : candidates).push(task);
  }
  carryover.sort(byDueThenOrderSheet);
  candidates.sort(byDueThenOrderSheet);
  return { carryover, candidates };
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

/** Active = not completed, not archived (mirrors store isActive). */
function isActiveTask(t: Task): boolean {
  return !t.completed && !t.archived;
}

function byDueThenOrder(a: Task, b: Task): number {
  return (a.dueAt ?? '').localeCompare(b.dueAt ?? '') || a.order - b.order;
}

/**
 * Rail next-deadline (decision 2): only tasks planned for today are
 * on the desk, so only they may surface as "next". A warehouse task
 * with a sooner deadline stays quiet in the library.
 */
export function nextDeadlineToday(
  tasks: readonly Task[],
  todayKey: string,
  nowMs: number,
): Task | undefined {
  return tasks
    .filter(
      (t) =>
        isActiveTask(t) &&
        t.focusDate === todayKey &&
        t.dueAt !== null &&
        Date.parse(t.dueAt) >= nowMs,
    )
    .sort(byDueThenOrder)[0];
}

/**
 * Rail overdue (decision 2): overdue tasks planned for today only.
 * Overdue warehouse tasks are the library's business, not the desk's.
 */
export function overduePlannedToday(
  tasks: readonly Task[],
  todayKey: string,
  nowMs: number,
): Task[] {
  return tasks
    .filter(
      (t) =>
        isActiveTask(t) &&
        t.focusDate === todayKey &&
        t.dueAt !== null &&
        Date.parse(t.dueAt) < nowMs,
    )
    .sort(byDueThenOrder);
}

/** Active tasks planned for a given day (e.g. tomorrow's preview). */
export function plannedOn(tasks: readonly Task[], dayKey: string): Task[] {
  return tasks
    .filter((t) => isActiveTask(t) && t.focusDate === dayKey)
    .sort(
      (a, b) =>
        (a.dueLocalTime ?? '99:99').localeCompare(b.dueLocalTime ?? '99:99') ||
        a.order - b.order,
    );
}

export interface CalendarDayEntry {
  task: Task;
  /** Task is due this day (dueLocalDate). */
  due: boolean;
  /** Task is planned this day (focusDate). */
  planned: boolean;
}

/**
 * Library calendar entries (decision 11): a task appears on its due
 * day and on its planned day; when both are the same day it is one
 * entry carrying both markers, never a duplicate chip. Whatever the
 * caller filtered in is shown (completed/archived included, as with
 * due chips before). Due entries sort before planned-only ones.
 */
export function calendarEntriesByDay(
  tasks: readonly Task[],
): Map<string, CalendarDayEntry[]> {
  const map = new Map<string, CalendarDayEntry[]>();
  const add = (day: string, task: Task, kind: 'due' | 'planned') => {
    const entries = map.get(day) ?? [];
    const existing = entries.find((e) => e.task.id === task.id);
    if (existing) existing[kind] = true;
    else entries.push({ task, due: kind === 'due', planned: kind === 'planned' });
    map.set(day, entries);
  };
  for (const t of tasks) {
    if (t.dueLocalDate) add(t.dueLocalDate, t, 'due');
    if (t.focusDate) add(t.focusDate, t, 'planned');
  }
  for (const entries of map.values()) {
    entries.sort(
      (a, b) =>
        Number(b.due) - Number(a.due) ||
        (a.task.dueLocalTime ?? '99:99').localeCompare(b.task.dueLocalTime ?? '99:99') ||
        a.task.order - b.task.order,
    );
  }
  return map;
}
