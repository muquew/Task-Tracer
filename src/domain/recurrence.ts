/**
 * Recurrence successor spawning and skip, per behavior inventory:
 * completing a repeating task creates exactly one successor with lineage
 * links; an existing future occurrence is never duplicated; subtasks are
 * copied reset with fresh ids; the successor is not in today's plan.
 */
import type { Task } from '../data/types';
import type { TaskDates } from './task-dates';
import { createUniqueNumericId, type IdMintOptions } from './ids';

export interface CompleteResult {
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
 * Complete (or uncomplete) tasks by id. Completing a repeating task spawns
 * its successor unless a future occurrence already exists
 * (nextRepeatTaskId resolves), matching the no-duplicate rule.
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
      const future =
        task.nextRepeatTaskId !== null ? byId.get(task.nextRepeatTaskId) : undefined;
      if (!future) {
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
          focusDate: null,
          snoozedUntil: null,
          lastReminderAt: null,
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

/** Skip: advance the tail occurrence's own due date; no new record. */
export function skipRepeat(tasks: readonly Task[], id: number, dates: TaskDates): Task[] {
  return tasks.map((t) => {
    if (t.id !== id || !hasRepeat(t)) return t;
    const rule = dates.getTaskRepeatRule(t);
    return { ...t, ...dates.calculateNextRepeatDueFields(t, rule), snoozedUntil: null, lastReminderAt: null };
  });
}
