import type { Task } from '../domain/types';
import { TaskConflictError } from '../data/repository';
import { clampTaskOrder, getRepeatDeletionUpdates, ORDER_STEP } from '../data/normalize';
import { parseQuickAddInput } from '../domain/task-input';
import { taskInputNames } from '../domain/library';
import {
  blockedRevivalIds,
  findExistingRepeatSuccessor,
  hasRepeat,
  setCompleted,
  skipRepeat,
} from '../domain/recurrence';
import { createUniqueNumericId } from '../domain/ids';
import { capturePlan, isTodayFull } from '../domain/planning';
import { dates } from '../domain/dates';
import { showToast } from './toast';
import {
  currentStrings as s,
  ensureRepository,
  queuedWrite,
  session,
} from './task-session';
import { localDateKey } from './selectors';
import { diffTasks, usedTaskIds } from './task-io';
import type { NewTaskFields } from './task-types';
import type { TaskState, TaskStoreHost } from './task-state';

/**
 * Core task mutations: the single commit path every edit funnels
 * through, plus create/update/complete/plan/archive/delete/move/
 * snooze/skip/reorder. Moved verbatim from tasks.ts; commitImpl is
 * also handed to the lifecycle slice (example tasks) so internal
 * callers bypass the queuedWrite wrapper exactly as before.
 */
export function createCoreActions({ get, set }: TaskStoreHost) {
  const commitImpl = async (nextTasks: Task[], options?: { toast?: string | undefined; undoable?: boolean; silent?: boolean }) => {
    // Patches clear optional fields with undefined; strip those keys so
    // they never reach IndexedDB (a stored undefined reads back as a
    // load-normalize "change" and bumps the revision under other tabs).
    nextTasks = nextTasks.map((task) => {
      if (!Object.values(task).includes(undefined)) return task;
      return Object.fromEntries(
        Object.entries(task).filter(([, value]) => value !== undefined),
      ) as Task;
    });
    const before = get().tasks;
    // Deletions splice repeat lineage of survivors in memory too (the
    // repository does the same persisted-side); otherwise a dangling
    // nextRepeatTaskId lets re-completion duplicate the successor.
    // Field-wise: a survivor the caller already edited keeps its fields.
    const nextIds = new Set(nextTasks.map((t) => t.id));
    const removedIds = before.filter((t) => !nextIds.has(t.id)).map((t) => t.id);
    if (removedIds.length) {
      const repairs = new Map(
        getRepeatDeletionUpdates(before, removedIds).map((t) => [t.id, t]),
      );
      if (repairs.size) {
        const beforeById = new Map(before.map((t) => [t.id, t]));
        nextTasks = nextTasks.map((task) => {
          const repair = repairs.get(task.id);
          const previous = beforeById.get(task.id);
          if (!repair || !previous) return task;
          const merged = { ...task };
          if (task.nextRepeatTaskId === previous.nextRepeatTaskId) {
            merged.nextRepeatTaskId = repair.nextRepeatTaskId;
          }
          if (task.repeatCreatedFrom === previous.repeatCreatedFrom) {
            merged.repeatCreatedFrom = repair.repeatCreatedFrom;
          }
          return merged;
        });
      }
    }
    const { put, deleteIds } = diffTasks(before, nextTasks);
    if (put.length === 0 && deleteIds.length === 0) return true;
    if (get().status === 'readonly') {
      // Read-only degradation: never let memory diverge from storage.
      // The banner offers emergency export + retry instead.
      if (!options?.silent) showToast(s().storageReadOnly, { tone: 'error' });
      return false;
    }
    const beforeViews = get().savedViews;
    set({ tasks: nextTasks });
    try {
      const repo = await ensureRepository();
      const receipt = await repo.applyTaskChanges({ put, deleteIds }, session.observedRevision);
      session.observedRevision = receipt.taskRevision;
      set({ revision: session.observedRevision, status: 'ready' });
      if (options?.undoable !== false) {
        session.undoEntry = {
          beforeTasks: before,
          beforeViews: null,
          afterRevision: session.observedRevision,
        };
        set({ canUndo: true });
      }
      if (options?.toast) {
        if (options.undoable === false) {
          showToast(options.toast);
        } else {
          showToast(options.toast, {
            actionLabel: s().undo,
            onAction: () => void get().undo(),
          });
        }
      }
      void beforeViews;
      return true;
    } catch (error) {
      if (error instanceof TaskConflictError) {
        await (session.loadImpl ? session.loadImpl() : get().load());
        if (!options?.silent) showToast(s().conflictToast, { tone: 'error' });
      } else {
        // Runtime storage failure: keep the in-memory snapshot so the
        // emergency-backup path can still export it.
        const quota =
          error instanceof DOMException && error.name === 'QuotaExceededError';
        set({ status: 'readonly', quotaWarning: quota || get().quotaWarning });
        if (!options?.silent) showToast(s().storageUnavailable, { tone: 'error' });
      }
      return false;
    }
  }
  const createTaskImpl = async (fields: NewTaskFields, toast?: string) => {
    const tasks = get().tasks;
    const now = new Date();
    let due;
    try {
      due =
        fields.dueLocalDate != null
          ? dates.createDueFields(fields.dueLocalDate, fields.dueLocalTime ?? undefined)
          : dates.clearDueFields();
    } catch {
      // Unresolvable due date (boundary years/zones): surface, never
      // throw through the queued action into an unhandled rejection.
      showToast(s().storageUnavailable, { tone: 'error' });
      return null;
    }
    const usedIds = usedTaskIds(tasks);
    const task: Task = {
      id: createUniqueNumericId(usedIds),
      name: fields.name.trim(),
      description: fields.description ?? '',
      project: fields.project ?? '',
      tags: fields.tags ?? [],
      ...due,
      // Decision 5: a task due at an explicit time still gets the
      // 15-minute deadline reminder by default; sound/vibration
      // stay off unless the task explicitly opts in (absent = off).
      // A date-only task is due 23:59 by convention, not by choice —
      // a default reminder would land at 23:44, so it gets none
      // unless the caller asks for one explicitly.
      reminderOffset:
        fields.reminderOffset ??
        (fields.dueLocalDate && fields.dueLocalTime ? 15 : -1),
      reminderRepeat: fields.reminderRepeat ?? -1,
      ...(fields.reminderSound === true ? { reminderSound: true } : {}),
      ...(fields.reminderVibration === true ? { reminderVibration: true } : {}),
      repeatType: fields.repeatType ?? 'none',
      repeatInterval: fields.repeatInterval ?? 1,
      repeatWeekdays: fields.repeatWeekdays ?? [],
      repeatPaused: fields.repeatPaused ?? false,
      ...(fields.repeatType === 'monthly' && fields.dueLocalDate
        ? { repeatAnchorDay: Number(fields.dueLocalDate.slice(8, 10)) }
        : {}),
      repeatSourceId: null,
      repeatCreatedFrom: null,
      nextRepeatTaskId: null,
      snoozedUntil: null,
      lastReminderAt: null,
      // Keep caller-minted subtask ids only when they collide with nothing;
      // duplicates / task-id collisions get fresh ids.
      subtasks: (fields.subtasks ?? []).map((subtask) => {
        if (Number.isSafeInteger(subtask.id) && !usedIds.has(subtask.id)) {
          usedIds.add(subtask.id);
          return subtask;
        }
        return { ...subtask, id: createUniqueNumericId(usedIds) };
      }),
      completed: false,
      completedAt: null,
      archived: false,
      archivedAt: null,
      focusDate: fields.focusDate ?? null,
      createdAt: now.toISOString(),
      order: clampTaskOrder(tasks.reduce((m, t) => Math.max(m, t.order), 0) + ORDER_STEP),
    };
    const ok = await commitImpl([...tasks, task], { toast: toast ?? s().taskAdded });
    return ok ? task : null;
  }
  const updateTaskImpl = async (id: number, patch: Partial<Task>, toast?: string) => {
    const tasks = get().tasks;
    const existing = tasks.find((t) => t.id === id);
    if (!existing) return false;
    // Moving the plan (incl. snooze) is a fresh planning decision:
    // the carryover marker from an earlier return no longer applies.
    const effective =
      'focusDate' in patch &&
      patch.focusDate !== existing.focusDate &&
      !('returnedFromFocusDate' in patch)
        ? { ...patch, returnedFromFocusDate: undefined }
        : patch;
    return commitImpl(
      tasks.map((t) => (t.id === id ? { ...t, ...effective, id } : t)),
      { toast },
    );
  }
  const completeManyImpl = async (ids: number[], completed: boolean) => {
    if (!completed) {
      // Reviving a dead occurrence while its series already has a
      // live one would fork the series; block those ids (toast),
      // revive the rest.
      const candidates = get().tasks
        .filter((t) => ids.includes(t.id) && t.completed && !t.archived)
        .map((t) => t.id);
      const blocked = new Set(blockedRevivalIds(get().tasks, candidates));
      if (blocked.size > 0) {
        ids = ids.filter((id) => !blocked.has(id));
        if (ids.length === 0) {
          showToast(s().repeatAlreadyScheduled, { tone: 'error' });
          return;
        }
        showToast(s().repeatAlreadyScheduled, { tone: 'error' });
      }
    }
    let next: Task[];
    let successors: Task[];
    try {
      ({ tasks: next, successors } = setCompleted(
        get().tasks,
        ids,
        completed,
        dates,
        new Date(),
      ));
    } catch {
      showToast(s().storageUnavailable, { tone: 'error' });
      return;
    }
    let toast: string | undefined;
    if (completed && successors.length === 1) {
      const succ = successors[0] as Task;
      toast = `${s().completedToast} · ${s().nextOccurrence} ${succ.dueLocalDate ?? ''}`;
    } else if (completed) {
      toast = s().completedToast;
    }
    await commitImpl(next, { toast });
  }
  const planManyImpl = async (ids: number[], planned: boolean) => {
    const todayKey = localDateKey(new Date());
    const idSet = new Set(ids);
    const before = get().tasks;
    // Planning or deliberately unplanning settles a returned task:
    // clear its carryover marker either way.
    const next = before.map((t) =>
      idSet.has(t.id)
        ? { ...t, focusDate: planned ? todayKey : null, returnedFromFocusDate: undefined }
        : t,
    );
    // Decision 10: batch-adding past a full desk still works — the
    // toast just adds a gentle, non-blocking hint (undo included).
    const newlyPlanned = planned
      ? before.filter(
          (t) => idSet.has(t.id) && !t.completed && !t.archived && t.focusDate !== todayKey,
        ).length
      : 0;
    const toast = !planned
      ? s().unplannedToast
      : newlyPlanned > 0 && isTodayFull(next, todayKey)
        ? `${s().plannedToast} · ${s().todayFullHint}`
        : s().plannedToast;
    await commitImpl(next, { toast });
  }
  const archiveManyImpl = async (ids: number[], archived: boolean) => {
    if (!archived) {
      // Unarchiving a dead occurrence while its series already has a
      // live one would fork the series; block those ids (toast),
      // restore the rest.
      const candidates = get().tasks
        .filter((t) => ids.includes(t.id) && t.archived && !t.completed)
        .map((t) => t.id);
      const blocked = new Set(blockedRevivalIds(get().tasks, candidates));
      if (blocked.size > 0) {
        ids = ids.filter((id) => !blocked.has(id));
        showToast(s().repeatAlreadyScheduled, { tone: 'error' });
        if (ids.length === 0) return;
      }
    }
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    await commitImpl(
      get().tasks.map((t) =>
        idSet.has(t.id)
          ? { ...t, archived, archivedAt: archived ? now : null }
          : t,
      ),
      { toast: archived ? s().archivedToast : s().restoredToast },
    );
  }
  const deleteManyImpl = async (ids: number[]) => {
    const idSet = new Set(ids);
    await commitImpl(
      get().tasks.filter((t) => !idSet.has(t.id)),
      { toast: s().deletedToast },
    );
  }

  // Pick<> restores the contextual typing the entries had inside
  // create<TaskState> (queuedWrite params infer from it).
  const actions: Pick<
    TaskState,
    | 'commit' | 'addFromCapture' | 'createTask' | 'updateTask'
    | 'saveEditorTask' | 'toggleComplete' | 'completeMany' | 'planToggle'
    | 'planMany' | 'archiveMany' | 'deleteMany' | 'moveMany' | 'snooze'
    | 'skip' | 'reorder' | 'archiveCompleted' | 'clearCompleted'
  > = {
    commit: queuedWrite(commitImpl),

    addFromCapture: queuedWrite(async (raw, focusToday, description, defaultProject) => {
      const now = new Date();
      const parsed = parseQuickAddInput(raw, {
        names: taskInputNames(get().tasks),
        now,
        dates,
      });
      if (!parsed.name.trim()) {
        showToast(s().nameRequired, { tone: 'error' });
        return null;
      }
      // Decision 1: a future-dated capture on Today (incl. the
      // ?add=/share paths, which land on Today) is planned for that
      // date in the library, not put on today's desk; the toast
      // says so and carries undo. No/today/past dates stay today.
      const plan = capturePlan(focusToday, parsed.date || null, localDateKey(now));
      const task = await createTaskImpl(
        {
          name: parsed.name,
          ...(description ? { description } : {}),
          project: parsed.project || defaultProject || '',
          tags: parsed.tags,
          dueLocalDate: parsed.date || null,
          dueLocalTime: parsed.time || null,
          focusDate: plan.focusDate,
        },
        plan.reroutedToLibrary
          ? s().capturePlannedFutureToast.replace('{date}', parsed.date)
          : undefined,
      );
      return task ? parsed : null;
    }),

    createTask: queuedWrite(createTaskImpl),
    updateTask: queuedWrite(updateTaskImpl),
    saveEditorTask: queuedWrite(async (id, patch, baselineRevision, toast) => {
      if (baselineRevision === null || baselineRevision !== session.observedRevision) return 'stale';
      const tasks = get().tasks;
      const existing = tasks.find((t) => t.id === id);
      if (!existing) return 'stale';
      // Editor patches always carry focusDate; only an actual plan
      // change settles a returned task's carryover marker — a rename
      // must not bury it back in the warehouse.
      const effective =
        'focusDate' in patch &&
        patch.focusDate !== existing.focusDate &&
        !('returnedFromFocusDate' in patch)
          ? { ...patch, returnedFromFocusDate: undefined }
          : patch;
      const ok = await commitImpl(
        tasks.map((t) => (t.id === id ? { ...t, ...effective, id } : t)),
        { toast, silent: true },
      );
      if (ok) return 'ok';
      // A write race lost to another tab reloads latest in commit(); that is
      // a stale edit too, not a storage failure.
      return session.observedRevision !== baselineRevision ? 'stale' : 'failed';
    }),

    toggleComplete: queuedWrite(async (id) => {
      const task = get().tasks.find((t) => t.id === id);
      if (!task) return;
      await completeManyImpl([id], !task.completed);
    }),

    completeMany: queuedWrite(completeManyImpl),
    planToggle: queuedWrite(async (id) => {
      const task = get().tasks.find((t) => t.id === id);
      if (!task) return;
      const planned = task.focusDate === localDateKey(new Date());
      await planManyImpl([id], !planned);
    }),

    planMany: queuedWrite(planManyImpl),
    archiveMany: queuedWrite(archiveManyImpl),
    deleteMany: queuedWrite(deleteManyImpl),
    moveMany: queuedWrite(async (ids, project) => {
      const idSet = new Set(ids);
      await commitImpl(
        get().tasks.map((t) => (idSet.has(t.id) ? { ...t, project } : t)),
        { toast: s().savedToast },
      );
    }),

    snooze: queuedWrite(async (id, minutes = 10) => {
      const task = get().tasks.find((t) => t.id === id);
      if (!task) return;
      const base = Math.max(
        Date.now(),
        task.snoozedUntil ? Date.parse(task.snoozedUntil) : 0,
      );
      const target = new Date(base + minutes * 60_000);
      // Decision 8: snoozing postpones the plan too — focusDate
      // moves to the snooze target's local date, so a task snoozed
      // past midnight leaves today's desk and is planned for the
      // day it will remind again. Labels say so everywhere.
      await updateTaskImpl(
        id,
        {
          snoozedUntil: target.toISOString(),
          focusDate: localDateKey(target),
          reminderRepeatCount: undefined,
        },
        minutes === 60 ? s().snoozedToast : `${s().snooze} · ${minutes} ${s().minutes}`,
      );
    }),

    skip: queuedWrite(async (id) => {
      const tasks = get().tasks;
      const task = tasks.find((t) => t.id === id);
      if (!task || !hasRepeat(task) || task.completed || task.archived) return;
      if (findExistingRepeatSuccessor(tasks, task)) {
        showToast(s().repeatAlreadyScheduled, { tone: 'error' });
        return;
      }
      try {
        await commitImpl(skipRepeat(tasks, id, dates), { toast: s().skippedToast });
      } catch {
        showToast(s().storageUnavailable, { tone: 'error' });
      }
    }),

    reorder: queuedWrite(async (orderedIds) => {
      const tasks = get().tasks;
      const byId = new Map(tasks.map((t) => [t.id, t]));
      const visible = orderedIds
        .map((id) => byId.get(id))
        .filter((t): t is Task => Boolean(t));
      if (visible.length < 2) return;
      // Preserve hidden tasks' slots: reuse the visible tasks' existing
      // order values, reassigned in the new sequence.
      const slots = visible.map((t) => t.order).sort((a, b) => a - b);
      const reassigned = new Map(visible.map((t, i) => [t.id, slots[i] as number]));
      await commitImpl(
        tasks.map((t) =>
          reassigned.has(t.id) ? { ...t, order: reassigned.get(t.id) as number } : t,
        ),
        { undoable: true },
      );
    }),

    archiveCompleted: queuedWrite(async () => {
      const ids = get()
        .tasks.filter((task) => task.completed && !task.archived)
        .map((task) => task.id);
      if (ids.length === 0) {
        showToast(s().nothingToClean);
        return;
      }
      await archiveManyImpl(ids, true);
    }),

    clearCompleted: queuedWrite(async () => {
      const ids = get()
        .tasks.filter((task) => task.completed && !task.archived)
        .map((task) => task.id);
      if (ids.length === 0) {
        showToast(s().nothingToClean);
        return;
      }
      await deleteManyImpl(ids);
    }),
  };
  return { commitImpl, actions };
}
