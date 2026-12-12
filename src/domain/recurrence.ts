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

export function hasRepeat(task: Task): boolean {
  return task.repeatType !== 'none' && !task.repeatPaused && task.dueAt !== null;
}

function isLive(task: Task): boolean {
  return !task.completed && !task.archived;
}

/**
 * Lineage index over a task set, built once and maintained as
 * successors spawn, so bulk completion stays linear instead of
 * rebuilding maps (and rescanning ids/orders) per completed task.
 */
interface SuccessorIndex {
  byId: Map<number, Task>;
  children: Map<number, number[]>;
  byRoot: Map<number, number[]>;
  usedIds: Set<number>;
  maxOrder: number;
}

function buildIndex(tasks: readonly Task[]): SuccessorIndex {
  const index: SuccessorIndex = {
    byId: new Map(),
    children: new Map(),
    byRoot: new Map(),
    usedIds: new Set(),
    maxOrder: 0,
  };
  for (const task of tasks) indexTask(index, task);
  return index;
}

function indexTask(index: SuccessorIndex, task: Task): void {
  index.byId.set(task.id, task);
  index.usedIds.add(task.id);
  for (const subtask of task.subtasks) index.usedIds.add(subtask.id);
  if (task.order > index.maxOrder) index.maxOrder = task.order;
  if (task.repeatCreatedFrom !== null) {
    const list = index.children.get(task.repeatCreatedFrom) ?? [];
    if (!list.includes(task.id)) list.push(task.id);
    index.children.set(task.repeatCreatedFrom, list);
  }
  if (task.repeatSourceId !== null) {
    const list = index.byRoot.get(task.repeatSourceId) ?? [];
    if (!list.includes(task.id)) list.push(task.id);
    index.byRoot.set(task.repeatSourceId, list);
  }
}

/**
 * Existing live future occurrence of `task`: follow nextRepeatTaskId
 * and repeatCreatedFrom child links (through deleted intermediates),
 * traversing THROUGH archived/completed successors — an archived or
 * completed successor with no live descendant does not block spawning
 * a fresh live one, and one with a live descendant resolves to that
 * descendant. Falls back to live descendants sharing the repeat root
 * (due after this occurrence) when links are broken.
 */
interface SuccessorSearch {
  live: Task | null;
  /** Latest-due archived/completed descendant; a spawned successor
   * chains through it so unarchiving/uncompleting it later cannot
   * fork the chain into two live occurrences. */
  deadTail: Task | null;
}

function findLiveSuccessor(
  index: SuccessorIndex,
  task: Task,
  seen: Set<number> = new Set(),
): SuccessorSearch {
  const queue: (number | null)[] = [
    task.nextRepeatTaskId,
    ...(index.children.get(task.id) ?? []),
  ];
  const visited = seen;
  visited.add(task.id);
  let deadTail: Task | null = null;
  const noteDead = (candidate: Task) => {
    if (
      !deadTail ||
      (candidate.dueLocalDate ?? '') > (deadTail.dueLocalDate ?? '')
    ) {
      deadTail = candidate;
    }
  };
  for (let head = 0; head < queue.length; head++) {
    const candidateId = queue[head] as number | null;
    if (candidateId === null || visited.has(candidateId)) continue;
    visited.add(candidateId);
    const candidate = index.byId.get(candidateId);
    if (candidate && isLive(candidate)) return { live: candidate, deadTail };
    if (candidate) noteDead(candidate);
    // Dead (archived/completed) or deleted intermediate: keep walking
    // its outgoing links toward a live descendant.
    if (candidate?.nextRepeatTaskId != null) queue.push(candidate.nextRepeatTaskId);
    queue.push(...(index.children.get(candidateId) ?? []));
  }
  const root = task.repeatSourceId ?? task.id;
  for (const candidateId of index.byRoot.get(root) ?? []) {
    if (candidateId === task.id || visited.has(candidateId)) continue;
    const candidate = index.byId.get(candidateId);
    if (!candidate) continue;
    // Root siblings are only a future occurrence when due after this
    // one; an earlier live sibling must not block spawning. When this
    // task IS the root, any root descendant is its future (legacy).
    if (
      task.repeatSourceId !== null &&
      task.repeatSourceId !== task.id &&
      task.dueLocalDate !== null &&
      candidate.dueLocalDate !== null &&
      candidate.dueLocalDate <= task.dueLocalDate
    ) {
      continue;
    }
    if (isLive(candidate)) return { live: candidate, deadTail };
    noteDead(candidate);
    const descendant = findLiveSuccessor(index, candidate, visited);
    if (descendant.live) return descendant;
    if (descendant.deadTail) noteDead(descendant.deadTail);
  }
  return { live: null, deadTail };
}

export function findExistingRepeatSuccessor(
  tasks: readonly Task[],
  task: Task,
): Task | null {
  return findLiveSuccessor(buildIndex(tasks), task).live;
}

/**
 * One live occurrence per repeat series. Reviving a dead occurrence
 * (uncomplete / unarchive) while another occurrence of the same
 * series is already live would fork the series into two live tasks
 * that each spawn their own successor — so the revival is blocked
 * (the caller toasts and changes nothing) rather than archiving the
 * live successor out from under the user; toggling a predecessor
 * off and back on must keep its existing successor. Lineage is
 * followed through next/created-from links and the shared repeat
 * root, so a live predecessor counts too, not only a live successor.
 * When several occurrences are revived at once with no live one
 * present, the earliest-due revival wins and the rest are blocked.
 * Returns the subset of `revivedIds` that must not be revived.
 */
export function blockedRevivalIds(
  tasks: readonly Task[],
  revivedIds: readonly number[],
): number[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const revived = revivedIds
    .map((id) => byId.get(id))
    .filter((task): task is Task => Boolean(task && !isLive(task)))
    .sort(
      (a, b) =>
        (a.dueLocalDate ?? '').localeCompare(b.dueLocalDate ?? '') ||
        a.order - b.order,
    );
  if (revived.length === 0) return [];

  // Undirected lineage graph: explicit links plus shared-root groups
  // (root's own key is its id; descendants carry it as repeatSourceId).
  const neighbours = new Map<number, Set<number>>(
    tasks.map((task) => [task.id, new Set()]),
  );
  const link = (a: number | null, b: number | null) => {
    if (a === null || b === null || a === b) return;
    if (!neighbours.has(a) || !neighbours.has(b)) return;
    neighbours.get(a)?.add(b);
    neighbours.get(b)?.add(a);
  };
  const byRoot = new Map<number, number[]>();
  for (const task of tasks) {
    link(task.id, task.nextRepeatTaskId);
    link(task.repeatCreatedFrom, task.id);
    const root = task.repeatSourceId ?? task.id;
    const group = byRoot.get(root) ?? [];
    group.push(task.id);
    byRoot.set(root, group);
  }
  for (const group of byRoot.values()) {
    for (let i = 1; i < group.length; i++) link(group[0] as number, group[i] as number);
  }

  const componentOf = (start: number): number[] => {
    const component: number[] = [];
    const seen = new Set([start]);
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      const id = queue[head] as number;
      component.push(id);
      for (const next of neighbours.get(id) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return component;
  };

  const revivedSet = new Set(revived.map((task) => task.id));
  const allowedComponents = new Set<number>();
  const blocked: number[] = [];
  for (const task of revived) {
    const component = componentOf(task.id);
    if (component.length < 2) continue;
    const hasLiveOther = component.some((id) => {
      if (id === task.id || revivedSet.has(id)) return false;
      const other = byId.get(id);
      return Boolean(other && isLive(other));
    });
    // One revival per component per batch: a second revived
    // occurrence in the same series would fork it just the same.
    const componentKey = component.reduce((m, id) => Math.min(m, id), component[0] as number);
    if (hasLiveOther || allowedComponents.has(componentKey)) {
      blocked.push(task.id);
    } else {
      allowedComponents.add(componentKey);
    }
  }
  return blocked;
}

/**
 * focusDate is a device-local date, while dueLocalDate is wall time in
 * the task's due zone; convert through the due instant so a successor
 * lands on the desk on the device-local day it is due.
 */
function focusDateForDue(
  due: { dueAt: string | null; dueLocalDate: string | null },
  dates: TaskDates,
): string | null {
  if (!due.dueAt) return due.dueLocalDate;
  const instant = new Date(due.dueAt);
  return Number.isNaN(instant.getTime())
    ? due.dueLocalDate
    : dates.formatDateInputValue(instant);
}

/**
 * Complete (or uncomplete) tasks by id. Completing a repeating task spawns
 * its successor unless a live future occurrence already exists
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
  const index = buildIndex(tasks);
  const successors: Task[] = [];
  const working = [...tasks];
  const position = new Map(working.map((t, i) => [t.id, i]));

  for (const id of ids) {
    const task = index.byId.get(id);
    if (!task || task.archived || task.completed === completed) continue;
    let updated: Task = {
      ...task,
      completed,
      completedAt: completed ? now.toISOString() : null,
    };
    if (completed && hasRepeat(task)) {
      const { live: future, deadTail } = findLiveSuccessor(index, task);
      if (future) {
        // Reconnect a dangling/missing next link to the surviving future.
        if (updated.nextRepeatTaskId !== future.id) {
          updated = { ...updated, nextRepeatTaskId: future.id };
        }
      } else {
        const rule = dates.getTaskRepeatRule(task);
        const due = dates.calculateNextRepeatDueFields(task, rule);
        const successor: Task = {
          ...task,
          id: createUniqueNumericId(index.usedIds, idOptions),
          ...due,
          subtasks: task.subtasks.map((s) => ({
            ...s,
            id: createUniqueNumericId(index.usedIds, idOptions),
            completed: false,
          })),
          completed: false,
          completedAt: null,
          archived: false,
          archivedAt: null,
          // Auto-plan on its due date, not unplanned in the library
          // and not on today's desk (unless due today).
          focusDate: focusDateForDue(due, dates),
          snoozedUntil: null,
          lastReminderAt: null,
          // Fresh occurrence, fresh reminder-repeat budget; monthly anchor
          // survives clamped months (Jan 31 → Feb 28 → Mar 31). Optional
          // fields are omitted, never undefined, when unset.
          ...(task.repeatType === 'monthly'
            ? { repeatAnchorDay: dates.getMonthlyAnchorDay(task) }
            : { repeatAnchorDay: undefined }),
          reminderRepeatCount: undefined,
          // Fresh occurrence was never returned from a plan.
          returnedFromFocusDate: undefined,
          repeatSourceId: task.repeatSourceId ?? task.id,
          repeatCreatedFrom: deadTail?.id ?? task.id,
          nextRepeatTaskId: null,
          createdAt: now.toISOString(),
          order: Math.min(index.maxOrder + 10000, 4_000_000_000_000_000),
        };
        successors.push(successor);
        position.set(successor.id, working.length);
        working.push(successor);
        indexTask(index, successor);
        if (deadTail && deadTail.id !== task.id) {
          const relinked = { ...deadTail, nextRepeatTaskId: successor.id };
          const at = position.get(deadTail.id);
          if (at !== undefined) working[at] = relinked;
          index.byId.set(deadTail.id, relinked);
        }
        updated = { ...updated, nextRepeatTaskId: successor.id };
      }
    }
    working[position.get(id) as number] = updated;
    index.byId.set(id, updated);
  }
  return { tasks: working, successors };
}

/**
 * Skip: advance the tail occurrence's own due date; no new record.
 * Blocked (returns the set unchanged) when a live future occurrence is
 * already scheduled — legacy repeatAlreadyScheduled guard. An archived
 * or completed successor with no live descendant does not block.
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
      focusDate: focusDateForDue(due, dates),
      snoozedUntil: null,
      lastReminderAt: null,
      reminderRepeatCount: undefined,
      returnedFromFocusDate: undefined,
      repeatAnchorDay: t.repeatType === 'monthly' ? dates.getMonthlyAnchorDay(t) : undefined,
    };
  });
}
