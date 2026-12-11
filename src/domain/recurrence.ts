/**
 * Recurrence successor spawning and skip, per behavior inventory:
 * completing a repeating task creates exactly one successor with lineage
 * links; an existing future occurrence is never duplicated; subtasks are
 * copied reset with fresh ids; the successor is auto-planned for its
 * own due date (decision 9) — it waits in the library until that day,
 * then it is already on the desk.
 */
import type { Task } from './types';
import type { TaskDates } from './task-dates';
import { createUniqueNumericId, type IdMintOptions } from './ids';

interface CompleteResult {
  tasks: Task[];
  /** Successors created by this completion (for the toast). */
  successors: Task[];
}

function usedIds(tasks: readonly Task[]): Set<number> {
  const used = new Set<number>();
  for (const t of tasks) {
    used.add(t.id);
    for (const s of t.subtasks) used.add(s.id);
  }
  return used;
}

function maxOrder(tasks: readonly Task[]): number {
  let max = 0;
  for (const t of tasks) if (t.order > max) max = t.order;
  return max;
}

export function hasRepeat(task: Task): boolean {
  return task.repeatType !== 'none' && !task.repeatPaused && task.dueAt !== null;
}

/**
 * Existing future occurrence of `task`, ported from legacy
 * findExistingRepeatSuccessor: follow nextRepeatTaskId and
 * repeatCreatedFrom child links (through deleted intermediates), then
 * fall back to any descendant sharing the repeat root. A future found
 * this way blocks both successor spawning and skip.
 */
export function findExistingRepeatSuccessor(
  tasks: readonly Task[],
  task: Task,
): Task | null {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const children = new Map<number, number[]>();
  const byRoot = new Map<number, number[]>();
  for (const t of tasks) {
    if (t.repeatCreatedFrom !== null) {
      const list = children.get(t.repeatCreatedFrom) ?? [];
      list.push(t.id);
      children.set(t.repeatCreatedFrom, list);
    }
    if (t.repeatSourceId !== null) {
      const list = byRoot.get(t.repeatSourceId) ?? [];
      list.push(t.id);
      byRoot.set(t.repeatSourceId, list);
    }
  }
  const pending: (number | null)[] = [
    task.nextRepeatTaskId,
    ...(children.get(task.id) ?? []),
  ];
  const visited = new Set([task.id]);
  while (pending.length) {
    const candidateId = pending.pop() as number | null;
    if (candidateId === null || visited.has(candidateId)) continue;
    visited.add(candidateId);
    const candidate = byId.get(candidateId);
    if (candidate) return candidate;
    pending.push(...(children.get(candidateId) ?? []));
  }
  const root = task.repeatSourceId;
  if (root === null || root === task.id) {
    const descendantId = (byRoot.get(task.id) ?? []).find((id) => id !== task.id);
    if (descendantId !== undefined) return byId.get(descendantId) ?? null;
  }
  return null;
}

/**
 * Complete (or uncomplete) tasks by id. Completing a repeating task spawns
 * its successor unless a future occurrence already exists
 * (findExistingRepeatSuccessor), matching the no-duplicate rule.
 */
export function setCompleted(
  tasks: readonly Task[],
  ids: readonly number[],
  completed: boolean,
  dates: TaskDates,
  now: Date,
  idOptions: IdMintOptions = {},
): CompleteResult {
  const idSet = new Set(ids);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const successors: Task[] = [];
  let working = [...tasks];

  for (const id of ids) {
    const task = byId.get(id);
    if (!task || task.archived || task.completed === completed) continue;
    let updated: Task = {
      ...task,
      completed,
      completedAt: completed ? now.toISOString() : null,
    };
    if (completed && hasRepeat(task)) {
      const future = findExistingRepeatSuccessor(working, task);
      if (future) {
        // Reconnect a dangling/missing next link to the surviving future.
        if (updated.nextRepeatTaskId !== future.id) {
          updated = { ...updated, nextRepeatTaskId: future.id };
        }
      } else {
        const rule = dates.getTaskRepeatRule(task);
        const due = dates.calculateNextRepeatDueFields(task, rule);
        const used = usedIds(working);
        const successor: Task = {
          ...task,
          id: createUniqueNumericId(used, idOptions),
          ...due,
          subtasks: task.subtasks.map((s) => ({
            ...s,
            id: createUniqueNumericId(used, idOptions),
            completed: false,
          })),
          completed: false,
          completedAt: null,
          archived: false,
          archivedAt: null,
          // Auto-plan on its due date, not unplanned in the library
          // and not on today's desk (unless due today).
          focusDate: due.dueLocalDate,
          snoozedUntil: null,
          lastReminderAt: null,
          // Fresh occurrence, fresh reminder-repeat budget; monthly anchor
          // survives clamped months (Jan 31 → Feb 28 → Mar 31). Optional
          // fields are omitted, never undefined, when unset.
          ...(task.repeatType === 'monthly'
            ? { repeatAnchorDay: dates.getMonthlyAnchorDay(task) }
            : { repeatAnchorDay: undefined }),
          reminderRepeatCount: undefined,
          repeatSourceId: task.repeatSourceId ?? task.id,
          repeatCreatedFrom: task.id,
          nextRepeatTaskId: null,
          createdAt: now.toISOString(),
          order: maxOrder(working) + 10000,
        };
        successors.push(successor);
        working = [...working, successor];
        byId.set(successor.id, successor);
        updated = { ...updated, nextRepeatTaskId: successor.id };
      }
    }
    working = working.map((t) => (t.id === id ? updated : t));
    byId.set(id, updated);
  }
  void idSet;
  return { tasks: working, successors };
}

/**
 * Skip: advance the tail occurrence's own due date; no new record.
 * Blocked (returns the set unchanged) when a future occurrence is
 * already scheduled — legacy repeatAlreadyScheduled guard.
 */
export function skipRepeat(tasks: readonly Task[], id: number, dates: TaskDates): Task[] {
  const target = tasks.find((t) => t.id === id);
  // Only a live occurrence can be skipped: advancing a completed or
  // archived task would silently rewrite its history.
  if (!target || target.completed || target.archived || !hasRepeat(target)) {
    return [...tasks];
  }
  if (findExistingRepeatSuccessor(tasks, target)) {
    return [...tasks];
  }
  return tasks.map((t) => {
    if (t.id !== id || !hasRepeat(t)) return t;
    const rule = dates.getTaskRepeatRule(t);
    const due = dates.calculateNextRepeatDueFields(t, rule);
    return {
      ...t,
      ...due,
      // The occurrence moved; its plan moves with it (as with a
      // spawned successor), off today's desk until the new date.
      focusDate: due.dueLocalDate,
      snoozedUntil: null,
      lastReminderAt: null,
      reminderRepeatCount: undefined,
      repeatAnchorDay: t.repeatType === 'monthly' ? dates.getMonthlyAnchorDay(t) : undefined,
    };
  });
}
